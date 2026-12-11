"""`manage.py evaluer_chat` : précision du chat sur le corpus de référence (aucune base lue)."""
from django.core.management.base import BaseCommand

from apps.forecasting.chat_evaluation import MIN_ACCURACY, assistant_understand, evaluate, legacy_understand

ENGINES = {'assistant': assistant_understand, 'legacy': legacy_understand}


class Command(BaseCommand):
    help = "Mesure la compréhension du chat (intentions et entités) sur apps/forecasting/tests/chat_corpus.json."

    def add_arguments(self, parser):
        parser.add_argument('--engine', choices=sorted(ENGINES), default='assistant')
        parser.add_argument('--errors', type=int, default=15, help="Nombre d'erreurs détaillées à afficher.")

    def handle(self, *args, engine, errors, **options):
        report = evaluate(ENGINES[engine])
        self.stdout.write(f"Moteur : {engine} — {report['questions']} questions")
        self.stdout.write(f"Intention : {report['intent_accuracy']:.1%}   Entités : {report['entity_accuracy']:.1%}"
                          f"   (seuil {MIN_ACCURACY:.0%})")
        self.stdout.write(f"Erreurs d'intention par intention attendue : {report['misses_by_intent']}")
        for error in report['errors'][:errors]:
            self.stdout.write(f"  {error['q']!r} : attendu {error['expected']}, obtenu {error['got']}"
                              + (f", entités {error['entities']}" if error['entities'] else ''))
