"""Mise en forme du texte avant analyse : minuscules, sans accents ni ponctuation, nombres en chiffres,
expressions métier ramenées à un terme unique (fr/en)."""
import re
import unicodedata

NUMBER_WORDS = {
    'deux': 2, 'trois': 3, 'quatre': 4, 'cinq': 5, 'sept': 7, 'huit': 8, 'neuf': 9, 'dix': 10,
    'quinze': 15, 'vingt': 20, 'trente': 30, 'soixante': 60, 'cent': 100,
    'two': 2, 'three': 3, 'four': 4, 'five': 5, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10,
    'fifteen': 15, 'twenty': 20, 'thirty': 30, 'sixty': 60,
}
_TIME_UNITS = r'(?:jours?|semaines?|mois|ans?|days?|weeks?|months?|years?)'

# Expressions équivalentes → terme canonique. Les termes canoniques sont des mots simples repris par les intentions.
SYNONYMS = [
    (r'rupture de stock|en rupture|out of stock|plus de stock|en manque|epuises?|ran out|run out|tomber en rupture', 'rupture'),
    ((r'sous le seuil|(?:en |au )?dessous du seuil|inferieur au seuil|sous seuil|stock (?:bas|faible|minimum|min)|bas stock'
     r'|low stock|below (?:their |the )?minimum|below threshold'), 'sousseuil'),
    (r'meilleures? ventes?|(?:les )?plus vendus?|best sellers?|top ventes|se vendent le mieux|top selling|best selling|vendent le plus', 'topventes'),
    (r'chiffre d affaires|\bca\b|revenue|turnover', 'chiffreaffaires'),
    (r'qui fournit|qui livre|who supplies|supplied by|who delivers', 'fournisseur'),
    (r'lead times?|delais? de livraison', 'delai'),
    (r'prevus?|prevues?|previsions?|previ|forecasts?|predictions?', 'prevision'),
    (r'qte|qtt|quantites?|quantity|qty', 'quantite'),
    (r'dispo|disponibles?|available', 'disponible'),
    (r'stok|stocks', 'stock'),
    (r'ruptur|ruptures', 'rupture'),
    (r'artciles?|articles?|references|items?|prods', 'articles'),
    (r'fourn|fournisseurs|suppliers?|vendors?', 'fournisseur'),
    (r'recommandations?|recommander|recommendations?|reorder|suggestions?', 'recommandation'),
    (r'categories|categorie|category|familles?|gammes?', 'categorie'),
]
_SYNONYMS = [(re.compile(rf'\b(?:{pattern})\b'), canonical) for pattern, canonical in SYNONYMS]
_NUMBER = re.compile(r'\b(' + '|'.join(sorted(NUMBER_WORDS, key=len, reverse=True)) + r')\b')
_ONE = re.compile(rf'\b(?:un|une|one)\b(?= {_TIME_UNITS}\b)')


def strip_accents(text):
    return ''.join(c for c in unicodedata.normalize('NFKD', text) if not unicodedata.combining(c))


def basic(text):
    """Minuscules, sans accents ; tout ce qui n'est ni lettre ni chiffre devient une espace."""
    text = strip_accents((text or '').casefold())
    return re.sub(r'\s+', ' ', re.sub(r'[^a-z0-9]+', ' ', text)).strip()


def normalize(text):
    """Texte prêt pour la détection : forme de base, nombres en chiffres, synonymes métier."""
    text = _ONE.sub('1', _NUMBER.sub(lambda m: str(NUMBER_WORDS[m.group(1)]), basic(text)))
    for pattern, canonical in _SYNONYMS:
        text = pattern.sub(canonical, text)
    return text


def tokens(text):
    return text.split()
