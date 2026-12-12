"""Compréhension d'une question : intention, entités, confiance. Aucune requête en base ici :
les noms connus arrivent par un `NameIndex` (construit depuis la base par l'appelant, ou depuis le corpus)."""
import re
from dataclasses import dataclass, field

from django.utils import timezone

from . import context, intents, limits
from .entities import (
    best,
    close,
    extract_count,
    extract_movement,
    extract_order,
    extract_periods,
    extract_state,
    levenshtein,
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
# Denrées courantes citées en anglais alors que le catalogue est en français (sens unique, jamais l'inverse).
GLOSSARY = dict(pair.split(':') for pair in (
    'rice:riz flour:farine sugar:sucre oil:huile salt:sel milk:lait coffee:cafe water:eau juice:jus butter:beurre '
    'lentils:lentilles cement:ciment paint:peinture sand:sable plaster:platre soap:savon shampoo:shampooing '
    'toothpaste:dentifrice detergent:lessive bleach:javel battery:pile batteries:piles bulb:ampoule bulbs:ampoules '
    'keyboard:clavier mouse:souris pen:stylo pens:stylos notebook:cahier notebooks:cahiers yogurt:yaourt '
    'eggs:oeufs bread:pain wine:vin beer:biere').split())
# Mots qui portent l'intention : une faute de frappe les rendrait muets.
REAL_WORDS = frozenset(('provision', 'provisions'))   # à une lettre d'un mot clé, mais corrects
KEYWORDS = ('fournisseur', 'remboursement', 'remboursements', 'prevision', 'mouvement', 'mouvements', 'categorie',
            'recommandation')


def _bigrams(word):
    return {word[i:i + 2] for i in range(len(word) - 1)}


class NameIndex:
    """Noms de produits, fournisseurs et catégories, sous forme comparable, avec une présélection :
    seuls les noms dont un mot est identique ou proche d'un mot du message sont comparés en détail.

    Un mot à au plus MAX_TYPOS fautes d'un mot du message en partage au moins (paires distinctes − 2 × MAX_TYPOS)
    paires de lettres consécutives : ce seuil ne peut écarter aucun nom que la comparaison détaillée retiendrait.
    """
    MAX_TYPOS = 2

    def __init__(self, entries):
        self.entries = list(entries)
        self.by_word = {}      # mot d'un nom → positions des noms qui le contiennent
        self.by_bigram = {}    # paire de lettres → mots de noms qui la contiennent
        for position, entry in enumerate(self.entries):
            for word in set(entry.words):
                self.by_word.setdefault(word, []).append(position)
        for word in self.by_word:
            for gram in _bigrams(word):
                self.by_bigram.setdefault(gram, set()).add(word)
        self._positions = {(entry.kind, entry.pk): entry for entry in self.entries}

    def close_words(self, word):
        """Mots de noms identiques à `word` ou assez proches pour une faute de frappe."""
        found = {word} if word in self.by_word else set()
        if len(word) < 4:
            return found
        grams = _bigrams(word)
        needed = max(1, len(grams) - 2 * self.MAX_TYPOS)
        shared = {}
        for gram in grams:
            for candidate in self.by_bigram.get(gram, ()):
                shared[candidate] = shared.get(candidate, 0) + 1
        found.update(candidate for candidate, count in shared.items()
                     if count >= needed and abs(len(candidate) - len(word)) <= self.MAX_TYPOS and close(word, candidate))
        return found

    def candidates(self, text):
        """(noms susceptibles d'être cités dans `text`, dans l'ordre de l'index ; mot du message → mots de noms proches).

        La distance d'édition n'est calculée qu'une fois par mot distinct du vocabulaire présélectionné."""
        positions, close_map = set(), {}
        for word in set(text.split()):
            close_map[word] = self.close_words(word)
            for name_word in close_map[word]:
                positions.update(self.by_word[name_word])
        return [self.entries[position] for position in sorted(positions)], close_map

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
        entry = self._positions.get((kind, pk))
        return entry.name if entry else None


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
    via_llm: bool = False                              # intention donnée par l'IA, puis validée et résolue localement
    issue: tuple | None = None                         # (code, détail) : à dire plutôt que de répondre à côté

    def as_dict(self):
        return {'intent': self.intent, 'entities': self.entities}


def _localized(base, index):
    """Traduit un mot du glossaire seulement si le catalogue connaît le mot français et pas le mot anglais."""
    return ' '.join(
        GLOSSARY[word] if word in GLOSSARY and word not in index.by_word and GLOSSARY[word] in index.by_word else word
        for word in base.split())


def _corrected(text, index):
    """Mot clé mal tapé (une lettre d'écart) ramené à sa forme, sauf s'il appartient à un nom du catalogue."""
    words = text.split()
    for position, word in enumerate(words):
        if len(word) >= 7 and word not in KEYWORDS and word not in REAL_WORDS and word not in index.by_word:
            words[position] = next((key for key in KEYWORDS if levenshtein(word, key, 1) <= 1), word)
    return ' '.join(words)


def analyse(message, index):
    """Lecture d'un message seul : (classement des intentions, entités, ids, ambiguïtés, texte normalisé)."""
    text = _corrected(normalize(message), index)
    base = _localized(basic(message), index)
    matches = match_names(base, *index.candidates(base))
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
    # « pourquoi ? » porte sur ce qui précède, sauf si la question dit elle-même de quoi elle parle.
    why = limits.asks_why(basic(message))
    own = dict(entities)   # ce que la question nomme elle-même, avant toute reprise
    # « pourquoi les ventes… » nomme son sujet ; « pourquoi vais-je en manquer ? » a besoin du produit précédent.
    follow_up = (context.is_follow_up(text) or why and explicit not in ('SALES', 'COMPARE')) and bool(history or product_id)
    if follow_up:
        previous = (None, {}, {})
        for turn in reversed(list(history)):
            if turn.get('role') != 'user':
                continue
            p_ranked, p_entities, p_ids, p_ambiguous, _ = analyse(turn.get('content', ''), index)
            if why and p_ambiguous:
                break  # plusieurs noms possibles : n'en expliquer aucun, et ne pas remonter plus haut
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
    if intent == 'COUNT' and {'category', 'supplier'} & entities.keys() and 'product' not in entities:
        intent, explicit = 'PRODUCTS', None  # « combien de produits dans la catégorie X » : ceux-là, pas tout le catalogue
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
                         detect_language(message) or language, competing,
                         issue=limits.issue(_localized(basic(message), index), own if why else entities, follow_up and not why, index,
                                        timezone.localdate()))
