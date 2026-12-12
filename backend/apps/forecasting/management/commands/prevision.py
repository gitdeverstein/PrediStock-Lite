from django.core.management.base import BaseCommand, CommandError
from apps.forecasting.engine import run_forecast

class Command(BaseCommand):
    help = 'Générer des prévisions avec provenance par exécution et évaluation chronologique.'
    def add_arguments(self, parser): parser.add_argument('--horizon', type=int, default=30)
    def handle(self, *args, **options):
        result = run_forecast({'horizon': options['horizon']})
        if result['status'] != 'DONE': raise CommandError(str(result['errors']))
        self.stdout.write(self.style.SUCCESS(f"{result['predictions']} prédictions ; exécution {result['run_id']}"))
