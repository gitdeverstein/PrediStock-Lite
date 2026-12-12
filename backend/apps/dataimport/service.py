"""Moteur d'import complet, unique pour la commande `importer_donnees` et pour l'API.

`analyze` valide tout le classeur et prévisualise sans rien écrire ; `execute` écrit en une seule transaction.
"""
import logging
import os
import time
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path

from django.conf import settings
from django.db import transaction

from apps.core import backup
from apps.core.models import BackupRun
from apps.forecasting.assistant import names

from .cells import parse_sheets
from .erasure import erase, erase_counts
from .loading import LoadError, Loader
from .planning import Plan, plan_append
from .reading import read_workbook
from .validation import validate

REPLACE, APPEND = 'replace', 'append'
MODES = (REPLACE, APPEND)
#: Un verrou plus vieux vient d'un import interrompu (processus arrêté).
STALE_LOCK_SECONDS = 1800
LOCK_NAME = 'import.lock'
logger = logging.getLogger(__name__)
audit = logging.getLogger('predistock.dataimport.audit')


class ImportRefused(Exception):
    """L'import n'a pas eu lieu ou a été annulé en entier. `issues` détaille les erreurs du classeur."""

    def __init__(self, message, issues=()):
        super().__init__(message)
        self.issues = list(issues)


@dataclass
class Analysis:
    data: dict
    issues: list = field(default_factory=list)
    plans: dict = field(default_factory=dict)
    erased: dict = field(default_factory=dict)


@dataclass
class Result:
    mode: str
    added: dict
    skipped: list
    erased: dict
    backup_name: str = ''


def _parse(path):
    sheets, issues = read_workbook(path)
    if issues:
        return {}, issues
    data, issues = parse_sheets(sheets)
    if issues:
        return data, issues
    return data, validate(data)


def analyze(path):
    data, issues = _parse(path)
    if issues:
        return Analysis(data, issues)
    return Analysis(data, plans={REPLACE: Plan(data), APPEND: plan_append(data)}, erased=erase_counts())


def work_dir():
    """Dossier privé (hors médias) des fichiers en attente, de la progression et du verrou."""
    path = Path(settings.DATA_IMPORT_DIR)
    path.mkdir(parents=True, exist_ok=True)
    return path


def is_locked():
    """Un import (commande ou application) écrit-il en ce moment ?"""
    try:
        return time.time() - (work_dir() / LOCK_NAME).stat().st_mtime <= STALE_LOCK_SECONDS
    except FileNotFoundError:
        return False


@contextmanager
def import_lock():
    """Un seul import à la fois, entre la commande et le worker."""
    path = work_dir() / LOCK_NAME
    try:
        if time.time() - path.stat().st_mtime > STALE_LOCK_SECONDS:
            path.unlink()
    except FileNotFoundError:
        pass
    try:
        os.close(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY))
    except FileExistsError:
        raise ImportRefused('Un import est déjà en cours.')
    try:
        yield
    finally:
        path.unlink(missing_ok=True)


def _backup_before_replace():
    if backup.destination() is None:
        raise ImportRefused('Les sauvegardes sont désactivées : le remplacement des données est refusé.')
    result = backup.create_backup(trigger=BackupRun.Trigger.MANUAL, label=backup.PROTECTED_LABEL)
    if result.status == BackupRun.Status.FAILED:
        raise ImportRefused(f'La sauvegarde préalable a échoué : {result.error}')
    return Path(result.path).name


def execute(path, mode, user=None, progress=lambda step, done, total: None):
    """Importe `path`. Lève `ImportRefused` ; dans ce cas la base est restée dans son état précédent."""
    if mode not in MODES:
        raise ImportRefused('Mode d’import inconnu.')
    with import_lock():
        progress('validation', 0, 1)
        data, issues = _parse(path)
        if issues:
            raise ImportRefused('Le classeur contient des erreurs.', issues)
        backup_name = ''
        if mode == REPLACE:
            progress('sauvegarde', 0, 1)
            backup_name = _backup_before_replace()
        try:
            with transaction.atomic():
                erased = {}
                if mode == REPLACE:
                    progress('suppression', 0, 1)
                    plan = Plan(data)
                    erased = erase()
                else:
                    plan = plan_append(data)
                    if plan.issues:
                        raise ImportRefused('L’ajout est impossible sans fausser le stock.', plan.issues)
                Loader(plan.data, user, lambda done, total: progress('insertion', done, total)).run()
        except ImportRefused:
            raise
        except LoadError as error:
            raise ImportRefused('L’insertion a échoué.', [error.issue])
        except Exception as error:
            logger.exception('Import complet annulé')
            raise ImportRefused(f'L’insertion a échoué : {type(error).__name__} : {error}')
        names.invalidate()
    result = Result(mode, plan.counts(), plan.skipped, erased, backup_name)
    audit.info('import complet mode=%s utilisateur=%s ajoutes=%s ignores=%s effaces=%s sauvegarde=%s',
               mode, getattr(user, 'pk', None), sum(result.added.values()), len(result.skipped),
               sum(erased.values()), backup_name)
    return result
