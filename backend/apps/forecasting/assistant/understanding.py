"""Compréhension d'une question : intention, entités, confiance. Aucune requête en base ici :
les noms connus arrivent par un `NameIndex` (construit depuis la base par l'appelant, ou depuis le corpus)."""
import re
from dataclasses import dataclass, field

from . import context, intents
from .entities import (
    best,
    extract_count,
    extract_movement,
    extract_order,
    extract_periods,
    extract_state,
    make_entry,
    match_names,
)
from .normalize import basic, detect_language, normalize

# Intention par défaut quand le message ne cite qu'un nom (« riz makalioka ? »).
DEFAULT_FOR_KIND = (('product', 'STOCK'), ('supplier', 'SUPPLIER'), ('category', 'PRODUCTS'))
# Intentions qui portent sur des faits passés.
PAST_INTENTS = {'MOVEMENTS', 'SALES', 'PURCHASES', 'REFUNDS', 'TOP_SALES', 'COMPARE', 'SUPPLIER_PERF'}
# Une intention concurrente à au moins ce rapport du score retenu fait demander une précision.
COMPETING_RATIO = 0.9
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
    text: str = ''                                     # message normalisé
    language: str = 'fr'
    competing: list = field(default_factory=list)      # intentions presque à égalité avec la retenue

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
    for key, value in (('movement', extract_movement(text)), ('state', extract_state(text))):
        if value:
            entities[key] = value
    return intents.score(text), entities, ids, ambiguous, text


def _pick(ranked, entities):
    """Intention exprimée par les mots ; à défaut, celle qu'impose le seul nom cité."""
    explicit = ranked[0][0] if ranked and ranked[0][1] >= intents.EXPLICIT else None
    if explicit:
        boosted = sorted(((intent, value + 0.5 * any(KIND_BONUS.get(k) == intent for k in entities))
                          for intent, value in ranked), key=lambda item: item[1], reverse=True)
        return boosted[0][0], explicit
    return next((intent for kind, intent in DEFAULT_FOR_KIND if kind in entities), None), None


def understand(message, history=(), index=None, product_id=None, language='fr'):
    """Intention et entités d'un message, en tenant compte des questions précédentes de l'utilisateur.
    `language` : langue de l'interface, retenue quand le message ne permet pas de trancher."""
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
        intent, explicit = 'PRODUCTS', None  # « produits de la catégorie épicerie » : pas de concurrence à signaler
    if intent in PAST_INTENTS and entities.get('period') == 'next_7_days' and not re.search(r'\bdans\b|\bprochain|\bnext\b', text):
        entities['period'] = 'this_week'  # « sorties de la semaine » : la semaine en cours, pas les 7 jours à venir
    if intent == 'COMPARE':
        context.complete_comparison(entities)
    alternatives = [(name, value) for name, value in ranked if name != intent][:3]
    top = dict(ranked).get(intent, 0)
    competing = [] if follow_up or not explicit else [
        name for name, value in alternatives if value >= intents.EXPLICIT and value >= COMPETING_RATIO * top]
    return Understanding(intent, intents.confidence(ranked) if explicit else (0.5 if intent else 0.0),
                         alternatives, entities, ids, ambiguous, follow_up, text,
                         detect_language(message) or language, competing)
