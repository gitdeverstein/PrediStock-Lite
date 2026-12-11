"""`manage.py restaurer` : liste les sauvegardes, ou remet en place l'une d'elles (application arrêtée)."""
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.core.backup import BackupError, list_archives, restore_backup

CONFIRMATION = 'RESTAURER'


class Command(BaseCommand):
    help = ('Sans argument : liste les sauvegardes du dossier de sauvegarde. Avec une archive et '
            f'--confirm {CONFIRMATION} : remplace la base et les médias (arrêter runserver et qcluster avant).')

    def add_arguments(self, parser):
        parser.add_argument('archive', nargs='?', help='Chemin d\'une archive predistock-*.zip')
        parser.add_argument('--confirm', default='', help=f'Doit valoir {CONFIRMATION} pour restaurer.')

    def handle(self, *args, archive=None, confirm='', **options):
        if not archive:
            archives = list_archives()
            if not archives:
                self.stdout.write('Aucune sauvegarde trouvée (dossier : voir Paramètres › Sauvegardes).')
            for path in archives[:50]:
                self.stdout.write(f'{path}  ({path.stat().st_size} octets)')
            return
        if confirm != CONFIRMATION:
            raise CommandError(f'Restauration non lancée : ajouter --confirm {CONFIRMATION} '
                               'après avoir arrêté runserver et qcluster.')
        db_path = Path(str(settings.DATABASES['default']['NAME']))
        if 'memory' in str(db_path):
            raise CommandError('La base configurée n\'est pas un fichier.')
        try:
            report = restore_backup(archive, db_path=db_path, media_root=Path(settings.MEDIA_ROOT))
        except (BackupError, OSError, ValueError) as exc:
            raise CommandError(f'Restauration impossible : {exc}') from exc
        self.stdout.write(self.style.SUCCESS(f'Base et médias restaurés depuis {archive}.'))
        if report['previous_db']:
            self.stdout.write(f'Ancienne base conservée : {report["previous_db"]}')
        if report['previous_media']:
            self.stdout.write(f'Anciens médias conservés : {report["previous_media"]}')
