"""Questions de suivi : « et pour le sucre ? », « et le mois dernier ? », « et son fournisseur ? ».

Une question de suivi reprend l'intention et les entités de la dernière question de l'utilisateur ;
ce qu'elle précise elle-même (produit, période, intention) remplace ce qui est repris.
Seuls les messages de l'utilisateur sont relus : jamais les réponses de l'assistant.
"""
import re

_FOLLOW_UP = re.compile(r'^(?:et|and|puis|aussi)\b|\b(?:son|sa|ses|leur|leurs|its|their|ce produit|this product)\b')
NAME_KINDS = ('product', 'supplier', 'category')
PERIOD_KINDS = ('period', 'period2')
SAME_INTENT_ONLY = ('n', 'order')
# Période citée seule dans une comparaison : on la compare à la période en cours correspondante.
CURRENT_OF = {'last_month': 'this_month', 'last_week': 'this_week', 'yesterday': 'today'}


def is_follow_up(text):
    """`text` est la forme normalisée du message."""
    return bool(_FOLLOW_UP.search(text))


def merge(previous, own, own_explicit_intent):
    """Intention et entités d'une question de suivi.

    previous : (intent, entities, ids) de la question précédente ; own : (intent|None, entities, ids).
    """
    prev_intent, prev_entities, prev_ids = previous
    intent = own_explicit_intent or prev_intent
    entities, ids = dict(prev_entities), dict(prev_ids)
    own_intent, own_entities, own_ids = own
    if any(kind in own_entities for kind in NAME_KINDS):
        for kind in NAME_KINDS:
            entities.pop(kind, None)
            ids.pop(kind, None)
    if any(kind in own_entities for kind in PERIOD_KINDS):
        for kind in PERIOD_KINDS:
            entities.pop(kind, None)
    if intent != prev_intent:
        for kind in SAME_INTENT_ONLY:
            entities.pop(kind, None)
    entities.update(own_entities)
    ids.update(own_ids)
    return intent or own_intent, entities, ids


def complete_comparison(entities):
    """« plus qu'au mois dernier » : une seule période → comparer la période en cours à celle-ci."""
    if 'period' in entities and 'period2' not in entities and entities['period'] in CURRENT_OF:
        entities['period2'] = entities['period']
        entities['period'] = CURRENT_OF[entities['period']]
    return entities
