"""`manage.py sauvegarder` : sauvegarde immédiate de la base et des médias vers le dossier de sauvegarde (OneDrive détecté, ou PREDISTOCK_BACKUP_DIR)."""
from django.core.management.base import BaseCommand, CommandError

from apps.core.backup import create_backup
from apps.core.models import BackupRun


class Command(BaseCommand):
    help = 'Sauvegarde la base et les médias dans le dossier de sauvegarde (OneDrive détecté, ou PREDISTOCK_BACKUP_DIR).'

    def handle(self, *args, **options):
        result = create_backup(trigger=BackupRun.Trigger.MANUAL)
        if result.status == BackupRun.Status.FAILED:
            raise CommandError(result.error)
        self.stdout.write(self.style.SUCCESS(f'Sauvegarde créée : {result.path} ({result.size_bytes} octets)'))
