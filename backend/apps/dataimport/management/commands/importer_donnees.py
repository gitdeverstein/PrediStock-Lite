"""`manage.py importer_donnees <fichier> [--mode replace|append] [--dry-run] [--yes]`."""
from django.core.management.base import BaseCommand, CommandError
from django.db.models import Q

from apps.accounts.models import User
from apps.dataimport import erasure
from apps.dataimport.planning import LABELS
from apps.dataimport.service import APPEND, REPLACE, ImportRefused, analyze, execute

CONFIRMATION = 'EFFACER'
MAX_SHOWN = 50
CANCELLED = 'Importation annulée. Aucune donnée n’a été modifiée.'
UNCHANGED = 'Aucune donnée n’a été modifiée.'
STEPS = {'validation': 'Vérification du fichier', 'sauvegarde': 'Sauvegarde', 'suppression': 'Suppression',
         'insertion': 'Insertion'}


class Command(BaseCommand):
    help = 'Importe un classeur d’import complet : efface puis remplace, ou ajoute seulement.'

    def add_arguments(self, parser):
        parser.add_argument('fichier', help='Classeur .xlsx au format d’import complet')
        parser.add_argument('--mode', choices=(REPLACE, APPEND))
        parser.add_argument('--dry-run', action='store_true', help='vérifie et prévisualise sans rien écrire')
        parser.add_argument('--yes', action='store_true', help=f'remplace sans demander de saisir {CONFIRMATION}')
        parser.add_argument('--user', help='identifiant auquel rattacher les lignes sans utilisateur connu')

    def handle(self, *args, fichier, mode=None, dry_run=False, yes=False, user=None, **options):
        importer = self._importer(user)
        analysis = analyze(fichier)
        if analysis.issues:
            self._show_issues(analysis.issues)
            raise CommandError(f'Importation impossible. {UNCHANGED}')
        if dry_run:
            for name in ((mode,) if mode else (REPLACE, APPEND)):
                self._preview(analysis, name)
            self.stdout.write(f'Simulation : {UNCHANGED}')
            return
        if mode is None:
            mode = self._ask_mode()
            if mode is None:
                self.stdout.write(CANCELLED)
                return
        self._preview(analysis, mode)
        if analysis.plans[mode].issues:
            raise CommandError(f'Importation impossible. {UNCHANGED}')
        if mode == REPLACE and not yes and self._ask(f'Saisir {CONFIRMATION} pour confirmer : ') != CONFIRMATION:
            self.stdout.write(CANCELLED)
            return
        self._last_step = None
        try:
            result = execute(fichier, mode, importer, self._progress)
        except ImportRefused as error:
            self._show_issues(error.issues)
            raise CommandError(f'L’importation a échoué. Vos données précédentes sont intactes. Cause : {error}')
        self.stdout.write(self.style.SUCCESS(
            'Anciennes données écrasées, importation réussie.' if mode == REPLACE else 'Données ajoutées avec succès.'))
        self._counts('Ajoutés', result.added, LABELS)
        if result.skipped:
            self.stdout.write(f'Ignorés : {len(result.skipped)}')
        if result.backup_name:
            self.stdout.write(f'Sauvegarde préalable : {result.backup_name} (`manage.py restaurer` pour la remettre)')

    def _importer(self, username):
        if username:
            found = User.objects.filter(username=username).first()
            if not found:
                raise CommandError(f'Utilisateur inconnu : {username}')
            return found
        return User.objects.filter(is_active=True).filter(
            Q(is_superuser=True) | Q(role='Administrateur')).order_by('pk').first()

    def _ask(self, prompt):
        try:
            return input(prompt).strip()
        except (EOFError, KeyboardInterrupt):
            return ''

    def _ask_mode(self):
        self.stdout.write('Effacer les données existantes ou ajouter seulement les données ?\n'
                          '  1. Effacer les données (catalogue, stock, commandes, ventes, prévisions, alertes ; '
                          'les comptes sont conservés, une sauvegarde est créée)\n'
                          '  2. Ajouter les données (vos données actuelles sont conservées, les doublons ignorés)\n'
                          '  3. Annuler')
        return {'1': REPLACE, '2': APPEND}.get(self._ask('Votre choix : '))

    def _preview(self, analysis, mode):
        plan = analysis.plans[mode]
        if mode == REPLACE:
            self.stdout.write(self.style.WARNING(
                'Attention : ces données seront définitivement remplacées (les comptes sont conservés, '
                'une sauvegarde sera créée) :'))
            self._counts('Effacés', analysis.erased, erasure.labels())
            self._counts('Importés', plan.counts(), LABELS)
            return
        self.stdout.write(f'{sum(plan.counts().values())} éléments seront ajoutés ; {len(plan.skipped)} doublons '
                          'seront ignorés. Vos données actuelles sont conservées.')
        self._counts('Ajoutés', plan.counts(), LABELS)
        for item in plan.skipped[:MAX_SHOWN]:
            self.stdout.write(f'  ignoré : {item["sheet"]} ligne {item["row"]} ({item["key"]}) - {item["reason"]}')
        if len(plan.skipped) > MAX_SHOWN:
            self.stdout.write(f'  … et {len(plan.skipped) - MAX_SHOWN} autres')
        self._show_issues(plan.issues)

    def _counts(self, title, counts, labels):
        text = ', '.join(f'{labels.get(key, key)} {count}' for key, count in counts.items())
        self.stdout.write(f'{title} : {text or "rien"}')

    def _show_issues(self, issues):
        for issue in issues[:MAX_SHOWN]:
            self.stderr.write(str(issue))
        if len(issues) > MAX_SHOWN:
            self.stderr.write(f'… et {len(issues) - MAX_SHOWN} autres erreurs')

    def _progress(self, step, done, total):
        if step != self._last_step:
            self._last_step = step
            self.stdout.write(f'{STEPS[step]}…')
