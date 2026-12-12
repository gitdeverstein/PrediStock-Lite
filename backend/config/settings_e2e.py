"""Réglages des tests navigateur (frontend/e2e) : tout est écrit dans E2E_DIR, jamais dans le dépôt."""
import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

from .settings import *  # noqa: F401,F403
from .settings import BASE_DIR, DATABASES

if not os.getenv('E2E_DIR'):
    raise ImproperlyConfigured('E2E_DIR est obligatoire : ces réglages ne servent qu’aux tests navigateur.')
E2E_DIR = Path(os.environ['E2E_DIR']).resolve()
if E2E_DIR == Path(BASE_DIR) or Path(BASE_DIR) in E2E_DIR.parents:
    raise ImproperlyConfigured('E2E_DIR doit être hors du dossier backend.')

DEBUG = True
DATABASES = {'default': {**DATABASES['default'], 'NAME': E2E_DIR / 'db.sqlite3'}}
MEDIA_ROOT = str(E2E_DIR / 'media')
BACKUP_DIR = str(E2E_DIR / 'backups')
DATA_IMPORT_DIR = E2E_DIR / 'imports'
LOGGING = {'version': 1, 'disable_existing_loggers': False}
