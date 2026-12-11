"""Mesure de la compréhension du chat sur le corpus de référence (tests/chat_corpus.json).

Un « moteur » est une fonction `understand(message, history, names) -> {"intent": str|None, "entities": dict}`
où `names` contient les produits, fournisseurs et catégories connus du corpus. Aucune base n'est lue.

Entités attendues (clés absentes = non attendues) :
  product, supplier, category : nom exact tel qu'enregistré ;
  period, period2 : today, yesterday, tomorrow, this_week, last_week, next_week, this_month, last_month,
                    this_year, last_7_days, next_<N>_days, since_monday, month:<1-12> ;
  n : entier (top N, nombre de jours) ; order : "asc" pour « les moins … ».
"""
import json
from collections import Counter
from pathlib import Path

CORPUS_PATH = Path(__file__).resolve().parent / 'tests' / 'chat_corpus.json'
MIN_ACCURACY = 0.90


def load_corpus(path=CORPUS_PATH):
    with open(path, encoding='utf-8') as handle:
        return json.load(handle)


def evaluate(understand, corpus=None):
    """Précision des intentions et des entités ; détail des erreurs pour enrichir le moteur."""
    corpus = corpus or load_corpus()
    names = {key: corpus[key] for key in ('products', 'suppliers', 'categories')}
    intent_ok = entity_ok = entity_total = 0
    errors = []
    by_intent = Counter()
    for row in corpus['questions']:
        result = understand(row['q'], row.get('history', []), names) or {}
        got_intent, got_entities = result.get('intent'), result.get('entities') or {}
        good_intent = got_intent == row['intent']
        intent_ok += good_intent
        if not good_intent:
            by_intent[row['intent']] += 1
        wrong = {key: (value, got_entities.get(key)) for key, value in row['entities'].items() if got_entities.get(key) != value}
        entity_total += len(row['entities'])
        entity_ok += len(row['entities']) - len(wrong)
        if not good_intent or wrong:
            errors.append({'q': row['q'], 'expected': row['intent'], 'got': got_intent, 'entities': wrong})
    total = len(corpus['questions'])
    return {
        'questions': total,
        'intent_accuracy': intent_ok / total,
        'entity_accuracy': entity_ok / entity_total if entity_total else 1.0,
        'misses_by_intent': dict(by_intent.most_common()),
        'errors': errors,
    }


_INDEXES = {}


def assistant_understand(message, history, names):
    """Moteur local actuel (apps.forecasting.assistant), sur les noms du corpus."""
    from apps.forecasting.assistant import NameIndex, understand
    key = tuple(tuple(names[k]) for k in ('products', 'suppliers', 'categories'))
    index = _INDEXES.get(key)
    if index is None:
        index = _INDEXES[key] = NameIndex.from_names(names)
    return understand(message, history, index).as_dict()


def legacy_understand(message, history, names):
    """Comportement d'origine (nlp_engine + ChatView) : référence « avant refonte »."""
    from apps.forecasting.tests.legacy_engine import NLPEngine as engine
    product = engine.extract_product(message, names['products'])
    if not product:
        for turn in reversed(history):
            if turn['role'] == 'user':
                product = engine.extract_product(turn['content'], names['products'])
                if product:
                    break
    intent = engine.detect_intent(message) or ('STOCK' if product else None)
    if not intent and engine.is_conversational(message):
        intent = 'HELP'
    entities = {}
    if product:
        entities['product'] = product
    supplier = engine.extract_supplier_fuzzy(message, names['suppliers'])
    if supplier:
        entities['supplier'] = supplier
    return {'intent': intent, 'entities': entities}
