"""
WSGI config for config project.

It exposes the WSGI callable as a module-level variable named ``application``.

For more information on this file, see
https://docs.djangoproject.com/en/6.0/howto/deployment/wsgi/
"""

import os

from django.core.wsgi import get_wsgi_application

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')

application = get_wsgi_application()

# Sauvegarde automatique hors du PC, sans réglage ni worker séparé (voir apps/core/backup.py).
from apps.core.backup import start_auto_backup  # noqa: E402  (Django doit être prêt)

start_auto_backup()
