"""Corpus de référence du chat : forme du corpus et précision minimale du moteur de compréhension.

Score du moteur d'origine (nlp_engine), mesuré le 2026-12-11 avec `manage.py evaluer_chat --engine legacy` :
intention 34,2 % (53/155), entités 22,5 %.

Nouveau moteur (apps.forecasting.assistant), lot (b) : 100 % / 100 % sur les 155 questions d'origine, mais ses motifs
ont été écrits en les lisant. Mesure à l'aveugle sur 40 questions inédites, avant tout réglage : intention 77,5 %,
entités 93,3 % (ancien moteur : 35,0 % / 13,3 %). Ces 40 questions ont ensuite servi au réglage et sont ajoutées
au corpus (questions 156 à 195) comme cas de non-régression.
Lot (c) : seconde mesure à l'aveugle sur 40 nouvelles questions, avant réglage : intention 72,5 %, entités 97,0 %
(ancien moteur : 17,5 % / 9,1 %) ; après élargissement du vocabulaire : 97,5 % / 100 %. Ajoutées en questions 196 à 235.
Sur des tournures jamais vues, la précision réelle se situe donc autour de 72-78 % : le corpus mesure la non-régression.
"""
import re

from django.test import SimpleTestCase

from apps.forecasting.chat_evaluation import (
    MIN_ACCURACY,
    assistant_understand,
    evaluate,
    load_corpus,
)

INTENTS = {
    'COUNT', 'STOCK', 'RUPTURE', 'THRESHOLD', 'PRODUCTS', 'CATEGORY', 'SUPPLIER', 'PREDICTION', 'TOP_SALES',
    'RECOMMANDATION', 'STOCK_VALUE', 'MOVEMENTS', 'DORMANT', 'COMPARE', 'SALES', 'PURCHASES', 'ALERTS',
    'REFUNDS', 'SUPPLIER_PERF', 'SHORTAGE_RISK', 'HELP',
}
PERIOD = re.compile(r'^(today|yesterday|tomorrow|(this|last|next)_week|(this|last)_month|this_year|last_7_days'
                    r'|next_\d+_days|since_monday|month:(1[0-2]|[1-9]))$')

# Le moteur mesuré (`manage.py evaluer_chat --engine legacy` garde la référence d'origine).
ENGINE = assistant_understand


class CorpusShapeTests(SimpleTestCase):
    def setUp(self):
        self.corpus = load_corpus()

    def test_corpus_is_large_bilingual_and_has_follow_ups(self):
        questions = self.corpus['questions']
        self.assertGreaterEqual(len(questions), 120)
        self.assertGreaterEqual(sum(row['lang'] == 'en' for row in questions), 20)
        self.assertGreaterEqual(sum('history' in row for row in questions), 5)
        self.assertEqual({row['intent'] for row in questions}, INTENTS, 'every intent is exercised')

    def test_expected_entities_are_well_formed(self):
        known = {'product': set(self.corpus['products']), 'supplier': set(self.corpus['suppliers']),
                 'category': set(self.corpus['categories'])}
        for row in self.corpus['questions']:
            for key, value in row['entities'].items():
                with self.subTest(q=row['q'], key=key):
                    if key in known:
                        self.assertIn(value, known[key])
                    elif key in ('period', 'period2'):
                        self.assertRegex(value, PERIOD)
                    elif key == 'n':
                        self.assertIsInstance(value, int)
                    elif key == 'order':
                        self.assertEqual(value, 'asc')
                    else:
                        self.fail(f'unknown entity {key}')


class UnderstandingAccuracyTests(SimpleTestCase):
    def test_intents_and_entities_reach_the_minimum_accuracy(self):
        report = evaluate(ENGINE)
        summary = (f"intention {report['intent_accuracy']:.1%}, entités {report['entity_accuracy']:.1%} ; "
                   f"erreurs par intention : {report['misses_by_intent']}")
        self.assertGreaterEqual(report['intent_accuracy'], MIN_ACCURACY, summary)
        self.assertGreaterEqual(report['entity_accuracy'], MIN_ACCURACY, summary)
