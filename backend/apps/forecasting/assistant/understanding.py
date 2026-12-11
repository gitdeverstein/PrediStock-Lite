"""Compréhension d'une question : intention, entités, confiance. Aucune requête en base ici :
les noms connus arrivent par un `NameIndex` (construit depuis la base par l'appelant, ou depuis le corpus)."""
from dataclasses import dataclass, field

from . import context, intents
from .entities import (
    best,
    extract_count,
    extract_order,
    extract_periods,
    make_entry,
    match_names,
)
from .normalize import basic, normalize

# Intention par défaut quand le message ne cite qu'un nom (« riz makalioka ? »).
DEFAULT_FOR_KIND = (('product', 'STOCK'), ('supplier', 'SUPPLIER'), ('category', 'PRODUCTS'))
KIND_BONUS = {'product': 'STOCK', 'supplier': 'SUPPLIER', 'category': 'PRODUCTS'}


class NameIndex:
    """Noms de produits, fournisseurs et catégories, sous forme comparable."""

    def __init__(self, entries):
        self.entries = list(entries)

    @classmethod
    def from_names(cls, names):
        """`names` : {'products': [...], 'suppliers': [...], 'categories': [...]} (noms seuls, sans base)."""
        entries = []
        for kind, key in (('product', 'products'), ('supplier', 'suppliers'), ('category', 'categories')):
            entries += [make_entry(kind, position, name) for position, name in enumerate(names.get(key, []), 1)]
        return cls(entries)

    @classmethod
    def from_rows(cls, products=(), suppliers=(), categories=()):
        """Lignes (pk, nom) lues en base."""
        entries = [make_entry('product', pk, name) for pk, name in products]
        entries += [make_entry('supplier', pk, name) for pk, name in suppliers]
        entries += [make_entry('category', pk, name) for pk, name in categories]
        return cls(entries)

    def name_of(self, kind, pk):
        return next((e.name for e in self.entries if e.kind == kind and e.pk == pk), None)


@dataclass
class Understanding:
    intent: str | None
    confidence: float = 0.0
    alternatives: list = field(default_factory=list)   # [(intent, score)] concurrentes
    entities: dict = field(default_factory=dict)       # noms et valeurs (product, period, n…)
    ids: dict = field(default_factory=dict)            # product/supplier/category → pk
    ambiguous: dict = field(default_factory=dict)      # kind → [noms à égalité]
    follow_up: bool = False

    def as_dict(self):
        return {'intent': self.intent, 'entities': self.entities}


def analyse(message, index):
    """Lecture d'un message seul : (classement des intentions, entités, ids, ambiguïtés, texte normalisé)."""
    text = normalize(message)
    matches = match_names(basic(message), index.entries)
    entities, ids, ambiguous = {}, {}, {}
    for kind in ('product', 'supplier', 'category'):
        top, ties = best(matches, kind)
        if top:
            entities[kind], ids[kind] = top.entry.name, top.entry.pk
            if ties:
                ambiguous[kind] = [top.entry.name] + [m.entry.name for m in ties]
    periods = extract_periods(text)
    if periods:
        entities['period'] = periods[0]
        if len(periods) > 1:
            entities['period2'] = periods[1]
    count, order = extract_count(text), extract_order(text)
    if count is not None:
        entities['n'] = count
    if order:
        entities['order'] = order
    return intents.score(text), entities, ids, ambiguous, text


def _pick(ranked, entities):
    """Intention exprimée par les mots ; à défaut, celle qu'impose le seul nom cité."""
    explicit = ranked[0][0] if ranked and ranked[0][1] >= intents.EXPLICIT else None
    if explicit:
        boosted = sorted(((intent, value + 0.5 * any(KIND_BONUS.get(k) == intent for k in entities))
                          for intent, value in ranked), key=lambda item: item[1], reverse=True)
        return boosted[0][0], explicit
    return next((intent for kind, intent in DEFAULT_FOR_KIND if kind in entities), None), None


def understand(message, history=(), index=None, product_id=None):
    """Intention et entités d'un message, en tenant compte des questions précédentes de l'utilisateur."""
    index = index or NameIndex([])
    ranked, entities, ids, ambiguous, text = analyse(message, index)
    intent, explicit = _pick(ranked, entities)
    follow_up = context.is_follow_up(text) and bool(history or product_id)
    if follow_up:
        previous = (None, {}, {})
        for turn in reversed(list(history)):
            if turn.get('role') != 'user':
                continue
            p_ranked, p_entities, p_ids, _, _ = analyse(turn.get('content', ''), index)
            p_intent, _ = _pick(p_ranked, p_entities)
            if p_intent or p_entities:
                previous = (p_intent, p_entities, p_ids)
                break
        if product_id and 'product' not in previous[2] and not any(k in ids for k in context.NAME_KINDS):
            name = index.name_of('product', product_id)
            if name:
                previous = (previous[0], {**previous[1], 'product': name}, {**previous[2], 'product': product_id})
        intent, entities, ids = context.merge(previous, (intent, entities, ids), explicit)
        if intent is None:
            intent = next((i for kind, i in DEFAULT_FOR_KIND if kind in entities), None)
    if intent == 'CATEGORY' and 'category' in entities and 'product' not in entities:
        intent = 'PRODUCTS'  # « produits de la catégorie épicerie »
    if intent == 'COMPARE':
        context.complete_comparison(entities)
    alternatives = [(name, value) for name, value in ranked if name != intent][:3]
    return Understanding(intent, intents.confidence(ranked) if explicit else (0.5 if intent else 0.0),
                         alternatives, entities, ids, ambiguous, follow_up)
