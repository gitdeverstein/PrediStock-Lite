"""Extraction des entités : produits, fournisseurs, catégories, périodes, nombres et ordre.

Les noms sont comparés sur leur forme de base (sans accents ni ponctuation). Un nom est reconnu en entier,
ou partiellement quand au moins la moitié de ses mots significatifs sont présents (fautes de frappe tolérées).
Un nom reconnu en entier « consomme » ses mots : un nom partiel ne peut pas les réutiliser
(« Boissons Star » reconnu en entier n'est pas aussi la catégorie « Boissons »).
"""
import re
from dataclasses import dataclass, field

from .normalize import basic

STOPWORDS = {
    'de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'en', 'a', 'au', 'aux', 'et', 'un', 'une', 'sur', 'pour',
    'the', 'of', 'for', 'and', 'in', 'on', 'to', 's',
}
UNITS = {'l', 'ml', 'cl', 'kg', 'g', 'mg', 't', 'pc', 'pcs', 'sac', 'sacs', 'x'}
# Mots de la conversation : ils ne suffisent jamais à désigner un nom (« liste des produits » ≠ « Produit 01 »).
VOCABULARY = {
    'produit', 'produits', 'article', 'articles', 'stock', 'stocks', 'categorie', 'categories', 'fournisseur',
    'fournisseurs', 'vente', 'ventes', 'achat', 'achats', 'prix', 'product', 'products', 'item', 'items',
    'commande', 'commandes', 'alerte', 'alertes', 'reference', 'references',
    'rupture', 'ruptures', 'seuil', 'sous', 'dessous', 'aucun', 'sans', 'mouvement', 'mouvements', 'valeur', 'liste',
    'prevision', 'previsions', 'retour', 'retours', 'out', 'below', 'threshold', 'movement', 'movements', 'value', 'list',
    'forecast', 'order', 'supplier', 'sales',
}
# Nom long cité par un seul mot qui le distingue (« riz » pour « Riz Makalioka premium sac de … ») : retenu, avec un
# score fixe inférieur à toute vraie couverture, de sorte que deux produits en « riz » restent à égalité (précision).
PARTIAL_SCORE = 0.45
DISTINCTIVE_MAX_NAMES = 3   # un mot partagé par plus de noms ne distingue plus rien
DISTINCTIVE_MIN_LENGTH = 3
FUNCTION_WORDS = {'les', 'des', 'aux', 'sur', 'par', 'une', 'sans', 'avec', 'que', 'qui', 'pour', 'dans', 'the', 'and', 'for', 'with'}
MONTHS = {
    'janvier': 1, 'fevrier': 2, 'mars': 3, 'avril': 4, 'mai': 5, 'juin': 6, 'juillet': 7, 'aout': 8,
    'septembre': 9, 'octobre': 10, 'novembre': 11, 'decembre': 12,
    'january': 1, 'february': 2, 'march': 3, 'april': 4, 'june': 6, 'july': 7, 'august': 8,
    'september': 9, 'october': 10, 'november': 11, 'december': 12,
}  # « may » exclu : trop souvent un verbe en anglais.


def levenshtein(a, b, limit=3):
    """Distance d'édition, arrêtée dès qu'elle dépasse `limit` (comparaisons bornées)."""
    if abs(len(a) - len(b)) > limit:
        return limit + 1
    previous = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        current = [i]
        for j, cb in enumerate(b, 1):
            current.append(min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (ca != cb)))
        if min(current) > limit:
            return limit + 1
        previous = current
    return previous[-1]


def close(word, candidate):
    if word == candidate:
        return True
    if len(candidate) < 4 or len(word) < 4:
        return False
    return levenshtein(word, candidate, 2) <= (2 if len(candidate) >= 8 else 1)


@dataclass(frozen=True)
class Entry:
    kind: str           # product, supplier, category
    pk: int
    name: str
    form: str           # forme de base du nom complet
    words: tuple        # mots significatifs (sans mots vides, unités ni nombres)
    numbers: tuple      # nombres du nom (« 1 L », « 25 kg ») : départagent des noms voisins


def make_entry(kind, pk, name):
    form = basic(name)
    words = tuple(w for w in form.split() if w not in STOPWORDS and w not in UNITS and not w.isdigit())
    numbers = tuple(w for w in form.split() if w.isdigit())
    return Entry(kind, pk, name, form, words or tuple(form.split()), numbers)


@dataclass
class Match:
    entry: Entry
    score: float
    full: bool
    used: frozenset = field(default_factory=frozenset)
    numbers: int = 0    # nombres du nom présents dans le message


def match_names(text, entries, close_map=None):
    """Noms reconnus dans le texte, du plus sûr au moins sûr. `text` est la forme de base du message.
    `close_map` (mot du message → mots de noms proches), s'il est fourni, évite de recalculer les distances."""
    is_close = (lambda w, name_word: name_word in close_map.get(w, ())) if close_map is not None else close
    padded = f' {text} '
    words = text.split()
    word_set = set(words)
    matches, consumed = [], set()
    for entry in sorted(entries, key=lambda e: len(e.form), reverse=True):
        if entry.form and f' {entry.form} ' in padded:
            used = frozenset(entry.form.split())
            if not used & consumed:
                matches.append(Match(entry, 2.0 + len(entry.form) / 100, True, used))
                consumed |= used
    full_pks = {(m.entry.kind, m.entry.pk) for m in matches}
    free = [w for w in words if w not in consumed]
    first_close = {}  # mot de nom → premier mot libre du message qui lui est proche (calculé une fois)
    frequency = {}    # mot de nom → nombre de noms qui le contiennent (exact : toujours tous présents dans `entries`)
    for entry in entries:
        for name_word in set(entry.words):
            frequency[name_word] = frequency.get(name_word, 0) + 1
    rejected = []   # noms trop peu couverts, repris s'ils partagent les mots d'un nom retenu
    for entry in entries:
        if (entry.kind, entry.pk) in full_pks:
            continue
        hit, exact, distinctive = set(), 0, False
        for name_word in entry.words:
            if name_word not in first_close:
                first_close[name_word] = next((w for w in free if is_close(w, name_word)), None)
            found = first_close[name_word]
            if found:
                hit.add(found)
                exact += found == name_word
                distinctive = distinctive or (
                    found == name_word and name_word not in VOCABULARY and name_word not in FUNCTION_WORDS and name_word.isalpha()
                    and len(name_word) >= DISTINCTIVE_MIN_LENGTH and frequency[name_word] <= DISTINCTIVE_MAX_NAMES)
        partial = False
        if not hit or len(hit) * 2 < len(entry.words):
            if not (entry.kind == 'product' and distinctive):
                if hit and entry.kind == 'product' and not hit <= VOCABULARY:
                    rejected.append(Match(entry, PARTIAL_SCORE, False, frozenset(hit)))
                continue
            partial = True
        if not exact and len(hit) < len(entry.words):
            continue  # une seule faute de frappe sur un nom partiel : trop fragile (« vite » ≠ « Eau Vive »)
        if hit <= VOCABULARY:
            continue  # seuls des mots courants : le nom doit être cité en entier (« Produit 01 »)
        score = PARTIAL_SCORE if partial else len(hit) / len(entry.words)
        numbers = sum(n in word_set for n in entry.numbers)
        score += 0.1 * numbers  # « 1 L » plutôt que « 2 L »
        matches.append(Match(entry, score, False, frozenset(hit), numbers))
    # « riz » retenu pour « Riz long sac » désigne aussi « Riz long premium » : il faudra demander lequel.
    named = [m.used for m in matches if not m.full and m.entry.kind == 'product']
    matches += [other for other in rejected
                # Mots écrits tels quels : « sable » ne propose pas un « câble ».
                if any(other.used >= used and used <= set(other.entry.words) for used in named)]
    return sorted(matches, key=lambda m: m.score, reverse=True)


def best(matches, kind):
    """Meilleure correspondance d'un type, et ses concurrentes à score égal (ambiguïté)."""
    of_kind = [m for m in matches if m.entry.kind == kind]
    if not of_kind:
        return None, []
    top = of_kind[0]
    # À égalité : même score, ou un nom qui contient tous les mots que la personne a donnés.
    ties = [] if top.full else [m for m in of_kind[1:]
                                if abs(m.score - top.score) < 0.05 or (m.used >= top.used and m.numbers >= top.numbers)]
    return top, ties


# ── Périodes ─────────────────────────────────────────────────────────
_MONTH_RE = '|'.join(MONTHS)
PERIOD_PATTERNS = [
    (r"\baujourd hui\b|\btoday\b|\bdu jour\b", 'today'),
    (r'\bhier\b|\byesterday\b', 'yesterday'),
    (r'\bdemain\b|\btomorrow\b', 'tomorrow'),
    (r'\b(?:la )?semaine (?:derniere|passee)\b|\blast week\b', 'last_week'),
    (r'\b(?:la )?semaine prochaine\b|\bnext week\b', 'next_week'),
    (r'\bcette semaine\b|\bthis week\b', 'this_week'),
    (r'\b(?:le |du |au )?mois (?:dernier|passe|precedent)\b|\blast month\b', 'last_month'),
    (r'\bce mois(?: ci)?\b|\bthis month\b|\bdu mois\b|\bmois en cours\b', 'this_month'),
    (r'\bcette annee\b|\bthis year\b|\bde l annee\b', 'this_year'),
    (r'\b(?:les |des )?(\d+) derniers jours\b|\blast (\d+) days\b', 'last_days'),
    (r'\bdans (\d+) jours?\b|\bin (\d+) days\b', 'next_days'),
    (r'\bdepuis lundi\b|\bsince monday\b', 'since_monday'),
    (r'\bde la semaine\b|\bla semaine\b', 'next_7_days'),
    (rf'\b(?:en |de |in |of |du mois de )?({_MONTH_RE})\b', 'month'),
]
_PERIODS = [(re.compile(pattern), code) for pattern, code in PERIOD_PATTERNS]


def extract_periods(text):
    """Périodes dans l'ordre où elles apparaissent, sous forme de codes (this_month, month:3, next_10_days…)."""
    found, taken = [], []
    for pattern, code in _PERIODS:
        for m in pattern.finditer(text):
            span = m.span()
            if any(span[0] < end and start < span[1] for start, end in taken):
                continue
            number = next((g for g in m.groups() if g), None)
            if code == 'month':
                value = f'month:{MONTHS[m.group(1)]}'
            elif code == 'last_days':
                value = f'last_{number}_days'
            elif code == 'next_days':
                value = f'next_{number}_days'
            else:
                value = code
            found.append((span[0], value))
            taken.append(span)
    return [value for _, value in sorted(found)]


# ── Nombres et ordre ─────────────────────────────────────────────────
def extract_count(text):
    """« top 5 » → 5 ; « le plus vendu » → 1 ; « depuis 30 jours », « 2 mois » → nombre de jours."""
    m = (re.search(r'\btop (\d+)\b', text)
         or re.search(r'\b(?:les |the )?(\d+) (?:premiers |meilleurs |best |derniers )?(?:produits |articles |products )?'
                      r'(?:topventes|moins vendus?|qui se vendent)', text))
    if m:
        return int(m.group(1))
    m = re.search(r'\b(\d+) (jours?|days?|semaines?|weeks?|mois|months?)\b', text)
    if m:
        number, unit = int(m.group(1)), m.group(2)
        return number * (7 if unit.startswith(('semaine', 'week')) else 30 if unit.startswith(('mois', 'month')) else 1)
    if re.search(r'\b(?:le|la) (?:produit |article )?(?:plus vendu|topventes)\b|\bproduit le plus vendu\b|\bproduit le topventes\b', text):
        return 1
    return None


def extract_order(text):
    return 'asc' if re.search(r'\bmoins vendus?\b|\bvendr?\w* le moins\b|\bsells? (?:the )?least\b|\bles moins\b|\bleast (?:sold|selling)\b|\bworst sellers?\b', text) else None


def extract_movement(text):
    """« entrées » → in, « sorties » → out (mouvements de stock)."""
    if re.search(r'\bentrees?\b|\bentres?\b|\brecus?\b|\breceptions?\b|\bincoming\b|\bentries\b|\breceived\b', text):
        return 'in'
    if re.search(r'\bsorties?\b|\bsortis?\b|\boutgoing\b|\bshipped\b', text):
        return 'out'
    return None


def extract_state(text):
    """État demandé : commandes en attente, remboursements non réglés."""
    if re.search(r'\bnon regles?\b|\bpas regles?\b|\bimpayes?\b|\bunsettled\b|\bunpaid\b', text):
        return 'unsettled'
    if re.search(r'\ben attente\b|\bpending\b|\bnon livre', text):
        return 'pending'
    return None
