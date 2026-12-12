"""Sauvegarde à chaud de la base et des médias vers un dossier hors du PC (ex. OneDrive synchronisé).

- La base est copiée par l'API de sauvegarde de SQLite (copie cohérente, l'application continue de tourner),
  contrôlée par `PRAGMA integrity_check`, puis rangée avec les médias et un manifeste dans une archive zip.
- L'archive est écrite sous un nom temporaire puis renommée : un dossier synchronisé n'envoie jamais un fichier partiel.
- Sans changement depuis la dernière archive, rien n'est écrit (les tables techniques sont ignorées dans l'empreinte).
- Rotation : tout est gardé 24 h, puis une archive par jour pendant `BACKUP_KEEP_DAYS` jours. Une archive
  « avant import » (créée avant de remplacer les données) n'est jamais supprimée automatiquement.
- Automatique, sans réglage : le serveur web lance `start_auto_backup()` au démarrage (`config/wsgi.py`, `config/asgi.py`)
  et sauvegarde toutes les `BACKUP_INTERVAL_MINUTES` ; la destination par défaut est choisie dans `settings.py`.

Base technique : aucune application métier n'est importée. Les alertes d'échec passent par le signal `backup_failed`.
"""
import hashlib
import json
import logging
import os
import re
import shutil
import sqlite3
import tempfile
import threading
import time
import zipfile
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path, PurePosixPath

from django.conf import settings
from django.db import connections
from django.dispatch import Signal
from django.utils import timezone

from .models import BackupRun

FORMAT_VERSION = 1
#: Suffixe d'une archive que la rotation ne supprime jamais.
PROTECTED_LABEL = 'avant-import'
ARCHIVE_RE = re.compile(rf'^predistock-(\d{{8}}-\d{{6}})(?:-\d+)?(-{PROTECTED_LABEL})?\.zip$')
# Tables qui changent sans action de l'utilisateur : elles ne déclenchent pas de nouvelle archive.
VOLATILE_TABLE_PREFIXES = ('core_backuprun', 'django_q_', 'django_session', 'sqlite_')

#: Envoyé quand une sauvegarde automatique échoue après une réussite (pas à chaque tentative).
backup_failed = Signal()

logger = logging.getLogger(__name__)
#: Délai avant la première sauvegarde automatique : laisse le serveur finir de démarrer.
STARTUP_DELAY_SECONDS = 30
#: Une archive temporaire plus vieille que ce délai vient d'une écriture interrompue (serveur arrêté, coupure).
STALE_PARTIAL_SECONDS = 600


class BackupError(Exception):
    """Sauvegarde ou restauration impossible ; le message est destiné à l'administrateur."""


@dataclass
class BackupResult:
    status: str
    path: str = ''
    size_bytes: int | None = None
    error: str = ''


def _now():
    """Heure locale du PC : c'est elle qu'on lit dans le nom des archives."""
    return datetime.now()


def destination():
    """Dossier de destination configuré, ou None."""
    value = (getattr(settings, 'BACKUP_DIR', '') or '').strip()
    return Path(value) if value else None


def _snapshot_database(target: Path):
    """Copie cohérente de la base courante dans `target`, contrôlée, en un seul fichier (journal DELETE)."""
    connection = connections['default']
    if connection.in_atomic_block:
        # SQLite attendrait indéfiniment le verrou de sa propre transaction.
        raise BackupError("La sauvegarde doit s'exécuter hors d'une transaction.")
    connection.ensure_connection()
    copy = sqlite3.connect(target)
    try:
        connection.connection.backup(copy)
        if copy.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
            raise BackupError("La copie de la base n'a pas passé le contrôle d'intégrité.")
        copy.execute('PRAGMA journal_mode=DELETE')
    finally:
        copy.close()


def _data_fingerprint(db_path: Path, media_files):
    """Empreinte des données utiles : tables métier (lignes triées) et liste des médias."""
    digest = hashlib.sha256()
    db = sqlite3.connect(db_path)
    try:
        tables = [name for (name,) in db.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
                  if not name.startswith(VOLATILE_TABLE_PREFIXES)]
        for table in tables:
            digest.update(f'\x00table:{table}'.encode())
            for row in db.execute(f'SELECT * FROM "{table}" ORDER BY rowid'):
                digest.update(repr(row).encode())
    finally:
        db.close()
    for relative, path in media_files:
        stat = path.stat()
        digest.update(f'\x00media:{relative}:{stat.st_size}:{stat.st_mtime_ns}'.encode())
    return digest.hexdigest()


def _media_files():
    root = Path(settings.MEDIA_ROOT)
    if not root.is_dir():
        return []
    return sorted((path.relative_to(root).as_posix(), path) for path in root.rglob('*') if path.is_file())


def _archive_path(folder: Path, stamp: datetime, label: str = ''):
    base = f'predistock-{stamp:%Y%m%d-%H%M%S}'
    suffix = f'-{label}' if label else ''
    candidate, n = folder / f'{base}{suffix}.zip', 2
    while candidate.exists():
        candidate, n = folder / f'{base}-{n}{suffix}.zip', n + 1
    return candidate


def create_backup(trigger=BackupRun.Trigger.AUTO, label=''):
    """Crée une archive si les données ont changé (toujours pour une sauvegarde manuelle). Ne lève pas d'exception.

    `label=PROTECTED_LABEL` : archive exclue de la rotation.
    """
    run = BackupRun.objects.create(status=BackupRun.Status.FAILED, trigger=trigger)
    try:
        folder = destination()
        if folder is None:
            raise BackupError('Sauvegardes désactivées (PREDISTOCK_BACKUP_DIR=off).')
        try:
            folder.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            raise BackupError(f'Destination inaccessible ({folder}) : {exc}') from exc
        _remove_stale_partials(folder)
        with tempfile.TemporaryDirectory(prefix='predistock-backup-') as work:
            snapshot = Path(work) / 'db.sqlite3'
            _snapshot_database(snapshot)
            media = _media_files()
            fingerprint = _data_fingerprint(snapshot, media)
            last = BackupRun.objects.filter(status=BackupRun.Status.CREATED).exclude(pk=run.pk).first()
            # Rien de neuf, et la dernière archive est bien dans ce dossier (pas déplacée, supprimée ni ailleurs).
            if trigger == BackupRun.Trigger.AUTO and last and last.fingerprint == fingerprint and (folder / last.file_name).is_file():
                _finish(run, BackupRun.Status.UNCHANGED, fingerprint=fingerprint, file_name=last.file_name)
                BackupRun.objects.filter(status=BackupRun.Status.UNCHANGED).exclude(pk=run.pk).delete()
                return BackupResult(BackupRun.Status.UNCHANGED, path=str(folder / last.file_name))
            stamp = _now()
            target = _archive_path(folder, stamp, label)
            partial = folder / f'.{target.name}.tmp'
            manifest = {
                'format': FORMAT_VERSION, 'created_at': stamp.isoformat(timespec='seconds'),
                'fingerprint': fingerprint, 'media_files': len(media), 'trigger': trigger,
            }
            try:
                with zipfile.ZipFile(partial, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
                    archive.writestr('manifest.json', json.dumps(manifest, indent=2))
                    archive.write(snapshot, 'db.sqlite3')
                    for relative, path in media:
                        archive.write(path, f'media/{relative}')
                with zipfile.ZipFile(partial) as archive:
                    if archive.testzip() is not None:
                        raise BackupError("L'archive écrite est illisible.")
                os.replace(partial, target)
            except OSError as exc:
                raise BackupError(f'Écriture impossible dans {folder} : {exc}') from exc
            finally:
                if partial.exists():
                    partial.unlink()
        size = target.stat().st_size
        _finish(run, BackupRun.Status.CREATED, fingerprint=fingerprint, file_name=target.name, size_bytes=size)
        apply_retention(folder, now=stamp)
        return BackupResult(BackupRun.Status.CREATED, path=str(target), size_bytes=size)
    except Exception as exc:  # une sauvegarde ratée ne doit jamais casser le worker ni la requête
        message = str(exc) if isinstance(exc, BackupError) else f'{type(exc).__name__} : {exc}'
        _finish(run, BackupRun.Status.FAILED, error=message)
        return BackupResult(BackupRun.Status.FAILED, error=message)
    finally:
        stale = list(BackupRun.objects.values_list('pk', flat=True)[500:])
        if stale:
            BackupRun.objects.filter(pk__in=stale).delete()


def _remove_stale_partials(folder: Path):
    """Retire les archives temporaires laissées par une écriture interrompue."""
    limit = time.time() - STALE_PARTIAL_SECONDS
    for partial in folder.glob('.predistock-*.zip.tmp'):
        try:
            if partial.stat().st_mtime < limit:
                partial.unlink()
        except OSError:
            pass  # fichier verrouillé par la synchronisation : on réessaiera au prochain passage


def _finish(run, status, **fields):
    for name, value in fields.items():
        setattr(run, name, value)
    run.status, run.finished_at = status, timezone.now()
    run.save()


def run_scheduled_backup():
    """Point d'entrée de la planification Django Q. Alerte une seule fois quand les sauvegardes se mettent à échouer."""
    previous = BackupRun.objects.exclude(status=BackupRun.Status.UNCHANGED).values_list('status', flat=True).first()
    result = create_backup(trigger=BackupRun.Trigger.AUTO)
    if result.status == BackupRun.Status.FAILED and previous != BackupRun.Status.FAILED:
        backup_failed.send(sender=BackupRun, error=result.error)
    return result.status


def apply_retention(folder: Path, now: datetime):
    """Garde tout sur 24 h, puis la plus récente de chaque jour sur `BACKUP_KEEP_DAYS` jours. Renvoie les fichiers supprimés."""
    keep_days = settings.BACKUP_KEEP_DAYS
    dated = []
    for path in folder.iterdir():
        match = ARCHIVE_RE.match(path.name)
        if match and not match.group(2) and path.is_file():
            dated.append((datetime.strptime(match.group(1), '%Y%m%d-%H%M%S'), path))
    removed, kept_days = [], set()
    for stamp, path in sorted(dated, reverse=True):
        age = now - stamp
        if age <= timedelta(days=1):
            continue
        if age <= timedelta(days=keep_days) and stamp.date() not in kept_days:
            kept_days.add(stamp.date())
            continue
        path.unlink()
        removed.append(path)
    return removed


def list_archives(folder: Path | None = None):
    folder = folder or destination()
    if folder is None or not folder.is_dir():
        return []
    return sorted((p for p in folder.iterdir() if ARCHIVE_RE.match(p.name)), key=lambda p: p.name, reverse=True)


def _safe_member(name: str):
    if name in ('manifest.json', 'db.sqlite3'):
        return True
    path = PurePosixPath(name)
    return (path.parts[:1] == ('media',) and not path.is_absolute() and '..' not in path.parts
            and ':' not in name and '\\' not in name)


def restore_backup(archive_path, *, db_path, media_root):
    """Remplace la base et les médias par ceux de l'archive. L'application doit être arrêtée.

    L'état courant est conservé à côté (`*.avant-restauration-<date>`). Renvoie les chemins de ces copies.
    """
    archive_path, db_path, media_root = Path(archive_path), Path(db_path), Path(media_root)
    stamp = f'{_now():%Y%m%d-%H%M%S}'
    with zipfile.ZipFile(archive_path) as archive:
        names = archive.namelist()
        unsafe = [name for name in names if not _safe_member(name)]
        if unsafe or 'db.sqlite3' not in names or 'manifest.json' not in names:
            raise BackupError(f"Archive refusée : contenu inattendu {unsafe[:3] or 'manifeste ou base absents'}.")
        manifest = json.loads(archive.read('manifest.json'))
        if manifest.get('format') != FORMAT_VERSION:
            raise BackupError(f"Format d'archive inconnu : {manifest.get('format')}.")
        report = {'previous_db': '', 'previous_media': ''}
        with tempfile.TemporaryDirectory(prefix='predistock-restore-') as work:
            incoming = Path(work) / 'db.sqlite3'
            incoming.write_bytes(archive.read('db.sqlite3'))
            check = sqlite3.connect(incoming)
            try:
                if check.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
                    raise BackupError("La base de l'archive n'a pas passé le contrôle d'intégrité.")
                if not check.execute("SELECT 1 FROM sqlite_master WHERE name='django_migrations'").fetchone():
                    raise BackupError("L'archive ne contient pas une base PrediStock.")
            finally:
                check.close()

            if db_path.exists():
                previous = db_path.with_name(f'{db_path.name}.avant-restauration-{stamp}')
                try:  # copie cohérente, WAL compris
                    current, saved = sqlite3.connect(db_path), sqlite3.connect(previous)
                    try:
                        current.backup(saved)
                    finally:
                        current.close(); saved.close()
                except sqlite3.DatabaseError:
                    shutil.copy2(db_path, previous)
                report['previous_db'] = str(previous)
            for suffix in ('-wal', '-shm', '-journal'):
                side = db_path.with_name(db_path.name + suffix)
                if side.exists():
                    side.unlink()
            shutil.copy2(incoming, db_path)

        if media_root.exists():
            previous_media = media_root.with_name(f'{media_root.name}.avant-restauration-{stamp}')
            media_root.rename(previous_media)
            report['previous_media'] = str(previous_media)
        media_root.mkdir(parents=True, exist_ok=True)
        for name in names:
            if name.startswith('media/') and not name.endswith('/'):
                target = media_root.joinpath(*PurePosixPath(name).parts[1:])
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(archive.read(name))
    return report


def remove_legacy_schedule(**kwargs):
    """Retire l'ancienne planification Django Q (appelé après `migrate`) : le serveur web sauvegarde lui-même."""
    from django_q.models import Schedule
    Schedule.objects.filter(name='predistock-sauvegarde').delete()


_scheduler: threading.Thread | None = None
_scheduler_lock = threading.Lock()


def scheduler_running() -> bool:
    return _scheduler is not None and _scheduler.is_alive()


def _ran_recently(seconds: float) -> bool:
    """Un autre processus du serveur (plusieurs workers) vient-il déjà de sauvegarder ?"""
    since = timezone.now() - timedelta(seconds=seconds)
    return BackupRun.objects.filter(trigger=BackupRun.Trigger.AUTO, started_at__gte=since).exists()


def _auto_backup_loop(stop: threading.Event):
    interval = settings.BACKUP_INTERVAL_MINUTES * 60
    if stop.wait(STARTUP_DELAY_SECONDS):
        return
    while True:
        try:
            if not _ran_recently(interval * 0.8):
                run_scheduled_backup()
        except Exception:  # le serveur doit continuer, la prochaine tentative peut réussir
            logger.exception('Sauvegarde automatique interrompue')
        finally:
            connections.close_all()  # connexions propres à ce fil
        if stop.wait(interval):
            return


def start_auto_backup(stop: threading.Event | None = None) -> bool:
    """Démarre la sauvegarde automatique dans le processus du serveur web (une seule fois). Renvoie True si elle tourne."""
    global _scheduler
    if destination() is None:
        return False
    with _scheduler_lock:
        if scheduler_running():
            return True
        _scheduler = threading.Thread(
            target=_auto_backup_loop, args=(stop or threading.Event(),), name='predistock-sauvegarde', daemon=True,
        )
        _scheduler.start()
    return True
