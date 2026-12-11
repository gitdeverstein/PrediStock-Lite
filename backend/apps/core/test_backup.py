"""Sauvegarde hors du PC : copie à chaud cohérente, contrôlée, rotation, restauration, API admin, alerte d'échec."""
import json
import os
import shutil
import sqlite3
import tempfile
import zipfile
from datetime import datetime, timedelta
from pathlib import Path
from unittest import mock

import threading
import time
from django.test import SimpleTestCase, TestCase, TransactionTestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.catalogue.models import Product
from apps.core import backup
from apps.core.models import BackupRun


def temp_dir(case):
    path = Path(tempfile.mkdtemp(prefix='predistock-backup-test-'))
    case.addCleanup(shutil.rmtree, path, ignore_errors=True)
    return path


class BackupCreationTests(TransactionTestCase):
    # Une vraie copie SQLite : pas de transaction englobante, comme dans le worker et les requêtes.
    def setUp(self):
        self.dest = temp_dir(self)
        self.media = temp_dir(self)
        (self.media / 'produits').mkdir()
        (self.media / 'produits' / 'riz.png').write_bytes(b'image')
        Product.objects.create(name='Riz sauvegardé', sku='BKP', price=10, current_stock=5)
        self.settings_override = override_settings(BACKUP_DIR=str(self.dest), MEDIA_ROOT=str(self.media))
        self.settings_override.enable()
        self.addCleanup(self.settings_override.disable)

    def archives(self):
        return sorted(self.dest.glob('predistock-*.zip'))

    def test_backup_contains_a_sound_database_media_and_manifest(self):
        result = backup.create_backup(trigger=BackupRun.Trigger.MANUAL)
        self.assertEqual(result.status, BackupRun.Status.CREATED)
        [archive] = self.archives()
        self.assertEqual(Path(result.path), archive)
        with zipfile.ZipFile(archive) as zf:
            names = set(zf.namelist())
            self.assertIn('db.sqlite3', names)
            self.assertIn('media/produits/riz.png', names)
            manifest = json.loads(zf.read('manifest.json'))
            extracted = temp_dir(self) / 'db.sqlite3'
            extracted.write_bytes(zf.read('db.sqlite3'))
        with sqlite3.connect(extracted) as db:
            self.assertEqual(db.execute('PRAGMA integrity_check').fetchone()[0], 'ok')
            self.assertEqual(db.execute("SELECT name FROM catalogue_product WHERE sku='BKP'").fetchone()[0], 'Riz sauvegardé')
        self.assertEqual(manifest['format'], 1)
        self.assertEqual(manifest['media_files'], 1)
        self.assertFalse(list(self.dest.glob('*.tmp')), 'no partial file may stay in the synced folder')

    def test_unchanged_data_creates_no_new_archive(self):
        backup.create_backup(trigger=BackupRun.Trigger.AUTO)
        second = backup.create_backup(trigger=BackupRun.Trigger.AUTO)
        self.assertEqual(second.status, BackupRun.Status.UNCHANGED)
        self.assertEqual(len(self.archives()), 1)

    def test_unchanged_data_is_still_archived_in_a_new_or_emptied_folder(self):
        backup.create_backup(trigger=BackupRun.Trigger.AUTO)
        new_dest = temp_dir(self)
        with override_settings(BACKUP_DIR=str(new_dest)):
            result = backup.create_backup(trigger=BackupRun.Trigger.AUTO)
        self.assertEqual(result.status, BackupRun.Status.CREATED)
        self.assertEqual(len(list(new_dest.glob('predistock-*.zip'))), 1)

    def test_a_change_in_data_or_media_creates_a_new_archive(self):
        backup.create_backup(trigger=BackupRun.Trigger.AUTO)
        Product.objects.create(name='Huile', sku='BKP2', price=5, current_stock=1)
        with mock.patch.object(backup, '_now', return_value=datetime.now() + timedelta(seconds=1)):
            self.assertEqual(backup.create_backup(trigger=BackupRun.Trigger.AUTO).status, BackupRun.Status.CREATED)
        (self.media / 'nouveau.txt').write_text('x')
        with mock.patch.object(backup, '_now', return_value=datetime.now() + timedelta(seconds=2)):
            self.assertEqual(backup.create_backup(trigger=BackupRun.Trigger.AUTO).status, BackupRun.Status.CREATED)
        self.assertEqual(len(self.archives()), 3)

    def test_manual_backup_is_written_even_without_changes(self):
        backup.create_backup(trigger=BackupRun.Trigger.AUTO)
        with mock.patch.object(backup, '_now', return_value=datetime.now() + timedelta(seconds=1)):
            self.assertEqual(backup.create_backup(trigger=BackupRun.Trigger.MANUAL).status, BackupRun.Status.CREATED)

    def test_without_destination_nothing_is_written_and_the_run_fails_clearly(self):
        with override_settings(BACKUP_DIR=''):
            result = backup.create_backup(trigger=BackupRun.Trigger.MANUAL)
        self.assertEqual(result.status, BackupRun.Status.FAILED)
        self.assertIn('PREDISTOCK_BACKUP_DIR', result.error)


class RetentionTests(TestCase):
    def test_keeps_last_day_then_one_per_day_for_the_retention_period(self):
        dest = temp_dir(self)
        now = datetime(2026, 12, 11, 12, 0)
        stamps = [now - timedelta(minutes=5 * i) for i in range(10)]          # dernières 24 h : toutes gardées
        stamps += [now - timedelta(days=2, hours=h) for h in (1, 3, 5)]       # même jour : la plus récente gardée
        stamps += [now - timedelta(days=40)]                                   # au-delà de 30 jours : supprimée
        for stamp in stamps:
            (dest / f"predistock-{stamp:%Y%m%d-%H%M%S}.zip").write_bytes(b'z')
        (dest / 'autre-fichier.zip').write_bytes(b'keep')
        with override_settings(BACKUP_KEEP_DAYS=30):
            removed = backup.apply_retention(dest, now=now)
        kept = sorted(p.name for p in dest.glob('predistock-*.zip'))
        self.assertEqual(len(kept), 10 + 1)
        self.assertEqual(len(removed), 3)
        self.assertTrue((dest / 'autre-fichier.zip').exists(), 'files PrediStock did not write are never touched')


class RestoreTests(TransactionTestCase):
    def test_restore_replaces_database_and_media_and_keeps_the_previous_ones(self):
        dest, media = temp_dir(self), temp_dir(self)
        (media / 'a.txt').write_text('sauvegardé')
        Product.objects.create(name='Riz restauré', sku='RST', price=10, current_stock=5)
        with override_settings(BACKUP_DIR=str(dest), MEDIA_ROOT=str(media)):
            archive = backup.create_backup(trigger=BackupRun.Trigger.MANUAL).path
        target = temp_dir(self)
        db_path, media_root = target / 'db.sqlite3', target / 'media'
        sqlite3.connect(db_path).close()
        (db_path.parent / 'db.sqlite3-wal').write_bytes(b'stale')
        media_root.mkdir(); (media_root / 'ancien.txt').write_text('avant')
        report = backup.restore_backup(archive, db_path=db_path, media_root=media_root)
        with sqlite3.connect(db_path) as db:
            self.assertEqual(db.execute("SELECT name FROM catalogue_product WHERE sku='RST'").fetchone()[0], 'Riz restauré')
        self.assertEqual((media_root / 'a.txt').read_text(), 'sauvegardé')
        self.assertFalse((media_root / 'ancien.txt').exists())
        self.assertFalse((db_path.parent / 'db.sqlite3-wal').exists(), 'a stale WAL would corrupt the restored base')
        self.assertTrue(Path(report['previous_db']).exists())
        self.assertTrue((Path(report['previous_media']) / 'ancien.txt').exists())

    def test_restore_refuses_an_archive_with_unsafe_paths(self):
        bad = temp_dir(self) / 'predistock-20261211-120000.zip'
        with zipfile.ZipFile(bad, 'w') as zf:
            zf.writestr('manifest.json', json.dumps({'format': 1}))
            zf.writestr('db.sqlite3', b'')
            zf.writestr('media/../../evil.txt', 'x')
        target = temp_dir(self)
        with self.assertRaises(backup.BackupError):
            backup.restore_backup(bad, db_path=target / 'db.sqlite3', media_root=target / 'media')
        self.assertFalse((target.parent / 'evil.txt').exists())


class BackupApiTests(TransactionTestCase):
    def setUp(self):
        self.dest = temp_dir(self)
        self.admin = User.objects.create_user(username='adm', email='adm@example.invalid', role='Administrateur')
        self.user = User.objects.create_user(username='usr', email='usr@example.invalid', role='Utilisateur')
        self.client = APIClient()

    def test_status_and_manual_run_are_reserved_to_administrators(self):
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.get('/api/core/backups/').status_code, 403)
        self.assertEqual(self.client.post('/api/core/backups/run/').status_code, 403)

    def test_admin_sees_the_status_and_can_back_up_now(self):
        self.client.force_authenticate(self.admin)
        with override_settings(BACKUP_DIR=str(self.dest), MEDIA_ROOT=str(temp_dir(self))):
            status = self.client.get('/api/core/backups/').data['data']
            self.assertTrue(status['configured'])
            self.assertIsNone(status['last_success'])
            run = self.client.post('/api/core/backups/run/')
            self.assertEqual(run.status_code, 200, run.data)
            self.assertEqual(run.data['data']['status'], 'CREATED')
            status = self.client.get('/api/core/backups/').data['data']
        self.assertEqual(status['interval_minutes'], 5)
        self.assertTrue(status['last_success']['file_name'].startswith('predistock-'))

    def test_unconfigured_destination_is_reported(self):
        self.client.force_authenticate(self.admin)
        with override_settings(BACKUP_DIR=''):
            self.assertFalse(self.client.get('/api/core/backups/').data['data']['configured'])
            self.assertEqual(self.client.post('/api/core/backups/run/').status_code, 400)


class FailureAlertTests(TestCase):
    def test_administrators_are_notified_once_when_backups_start_failing(self):
        from apps.notifications.models import Notification
        admin = User.objects.create_user(username='adm2', email='adm2@example.invalid', role='Administrateur')
        User.objects.create_user(username='usr2', email='usr2@example.invalid', role='Utilisateur')
        with override_settings(BACKUP_DIR=''):
            backup.run_scheduled_backup()
            backup.run_scheduled_backup()
        alerts = Notification.objects.filter(titre__icontains='sauvegarde')
        self.assertEqual(list(alerts.values_list('utilisateur', flat=True)), [admin.pk])


class TransactionGuardTests(TestCase):
    def test_a_backup_inside_a_transaction_fails_fast_instead_of_hanging(self):
        with override_settings(BACKUP_DIR=str(temp_dir(self))):
            result = backup.create_backup(trigger=BackupRun.Trigger.MANUAL)
        self.assertEqual(result.status, BackupRun.Status.FAILED)
        self.assertIn('transaction', result.error)


class DefaultDestinationTests(SimpleTestCase):
    """Aucun réglage : OneDrive s'il existe, sinon un dossier local ; PREDISTOCK_BACKUP_DIR garde la main."""

    def destination(self, **env):
        from config.settings import _backup_destination
        keys = ('PREDISTOCK_BACKUP_DIR', 'OneDriveCommercial', 'OneDriveConsumer', 'OneDrive')
        clean = {k: v for k, v in os.environ.items() if k not in keys}
        with mock.patch.dict(os.environ, {**clean, **env}, clear=True):
            return _backup_destination()

    def test_onedrive_is_used_when_present(self):
        onedrive = temp_dir(self)
        path, kind = self.destination(OneDrive=str(onedrive))
        self.assertEqual((Path(path), kind), (onedrive / 'PrediStock-sauvegardes', 'cloud'))

    def test_missing_onedrive_falls_back_to_a_local_folder(self):
        path, kind = self.destination(OneDrive=str(Path(tempfile.gettempdir()) / 'absent-onedrive-xyz'))
        self.assertEqual(kind, 'local')
        self.assertEqual(Path(path).name, 'sauvegardes')

    def test_explicit_folder_and_off_switch_win(self):
        self.assertEqual(self.destination(PREDISTOCK_BACKUP_DIR='D:/ailleurs', OneDrive=str(temp_dir(self))), ('D:/ailleurs', 'custom'))
        self.assertEqual(self.destination(PREDISTOCK_BACKUP_DIR='off'), ('', 'off'))


class AutoBackupSchedulerTests(SimpleTestCase):
    """Le serveur web sauvegarde lui-même, sans qcluster ; un autre processus qui vient de le faire n'est pas doublé."""

    def setUp(self):
        patcher = mock.patch.object(backup, 'STARTUP_DELAY_SECONDS', 0)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(setattr, backup, '_scheduler', None)

    def run_loop_once(self, ran_recently):
        stop = threading.Event()
        calls = []
        with mock.patch.object(backup, '_ran_recently', return_value=ran_recently), \
                mock.patch.object(backup, 'run_scheduled_backup', side_effect=lambda: (calls.append(1), stop.set())), \
                mock.patch.object(backup.connections, 'close_all'), \
                override_settings(BACKUP_DIR=str(temp_dir(self)), BACKUP_INTERVAL_MINUTES=1):
            self.assertTrue(backup.start_auto_backup(stop))
            self.assertTrue(backup.start_auto_backup(stop), 'second start reuses the running thread')
            deadline = time.time() + 5
            while not calls and time.time() < deadline and not ran_recently:
                time.sleep(0.02)
            if ran_recently:
                time.sleep(0.2)
            stop.set()
            backup._scheduler.join(5)
        return calls

    def test_the_server_thread_runs_the_backup(self):
        self.assertEqual(self.run_loop_once(ran_recently=False), [1])

    def test_a_recent_backup_from_another_process_is_not_repeated(self):
        self.assertEqual(self.run_loop_once(ran_recently=True), [])

    def test_disabled_backups_start_nothing(self):
        with override_settings(BACKUP_DIR=''):
            self.assertFalse(backup.start_auto_backup())
        self.assertFalse(backup.scheduler_running())

    def test_web_entry_points_start_the_scheduler(self):
        root = Path(__file__).resolve().parents[2]
        for name in ('wsgi.py', 'asgi.py'):
            self.assertIn('start_auto_backup()', (root / 'config' / name).read_text(encoding='utf-8'))


class LegacyScheduleTests(TestCase):
    def test_migrate_removes_the_old_qcluster_schedule(self):
        from django_q.models import Schedule
        Schedule.objects.create(name='predistock-sauvegarde', func='apps.core.backup.run_scheduled_backup')
        backup.remove_legacy_schedule()
        self.assertFalse(Schedule.objects.filter(name='predistock-sauvegarde').exists())


class StalePartialTests(SimpleTestCase):
    def test_interrupted_partial_archives_are_cleaned(self):
        folder = temp_dir(self)
        old, fresh = folder / '.predistock-old.zip.tmp', folder / '.predistock-new.zip.tmp'
        old.write_bytes(b'x'); fresh.write_bytes(b'y')
        past = time.time() - backup.STALE_PARTIAL_SECONDS - 60
        os.utime(old, (past, past))
        backup._remove_stale_partials(folder)
        self.assertEqual([p.name for p in folder.iterdir()], [fresh.name])
