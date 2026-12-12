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
    (r'proch(?:e|es) de la rupture|presque (?:en )?rupture|almost out(?: of stock)?|close to (?:running )?out|near(?:ly)? out of stock', 'sousseuil'),
    (r'rupture de stock|en rupture|rupures?|ruptue|non disponibles?|sold out|a sec|qui manquent|manquent actuellement|ne sont plus disponibles?|n est plus disponible|plus disponibles?|indisponibles?|unavailable|no longer available|out of stock|plus de stock|en manque|epuises?|ran out|run out|running out|runs out|tomber en rupture', 'rupture'),
    ((r'sous le seuil|(?:en |au )?dessous du seuil|(?:passent |passe )?sous le minimum|(?:en |au )?dessous du minimum|inferieur au seuil|sous seuil|stock (?:trop )?(?:bas|faible|minimum|min)|bas stock|reorder level|niveau de reapprovisionnement'
     r'|low stock|below (?:their |the )?minimum|below threshold|niveau minimal|niveau minimum|(?:minimal|minimum) level'), 'sousseuil'),
    (r'meilleures? ventes?|(?:les )?plus vendu[es]?s?|partent? le plus vite|part le plus vite|best sellers?|top ventes|plus populaires?|most popular|palmares|rapportent? le plus|most profitable|se vendr?ent le (?:mieux|plus)|se vend le (?:mieux|plus)|top selling|best selling|vendent le plus|sells? (?:the )?(?:best|most)', 'topventes'),
    (r'chif+res? d ?af+aires?|\bca\b|revenue|turnover|recettes?(?= (?:du|de la|de ce|de cette|d aujourd))', 'chiffreaffaires'),
    (r'qui (?:nous )?(?:fournit|livre|vend)|d ou (?:vient|viennent|provient)|where does \w+(?: \w+)? come from|who supplies|supplied by|who delivers|chez qui|aupres de qui|where do we buy', 'fournisseur'),
    (r'lead times?|delais? de livraison|delivery times?|temps de livraison', 'delai'),
    (r'prevus?|prevues?|previsions?|previ|forecasts?|predictions?|estimations?|estimates?|previsionnels?|previsionnelles?', 'prevision'),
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
    text = _ONE.sub('1', _NUMBER.sub(lambda m: str(NUMBER_WORDS[m.group(1)]), basic((text or '').casefold().replace('ça', 'cela'))))
    for pattern, canonical in _SYNONYMS:
        text = pattern.sub(canonical, text)
    return text


def tokens(text):
    return text.split()


_EN = {'the', 'what', 'which', 'how', 'is', 'are', 'do', 'does', 'we', 'our', 'of', 'for', 'show', 'list', 'will',
       'much', 'many', 'last', 'this', 'next', 'sales', 'products', 'product', 'level', 'items', 'supplier', 'suppliers',
       'can', 'you', 'who', 'supplies', 'categories', 'help', 'have', 'out', 'run', 'value', 'worth', 'refunds',
       'alerts', 'purchases', 'movements', 'forecast', 'week', 'month', 'year', 'today', 'yesterday', 'best', 'sellers',
       'delete', 'remove', 'add', 'update', 'create', 'price',
       'thank', 'thanks', 'why'}
_FR = {'le', 'la', 'les', 'de', 'des', 'du', 'quel', 'quels', 'quelle', 'quelles', 'combien', 'est', 'sont', 'pour',
       'et', 'nous', 'avons', 'moi', 'ce', 'cette', 'mois', 'semaine', 'produits', 'ventes', 'je', 'tu', 'qui', 'sur',
       'en', 'au', 'aux', 'l', 'd', 'un', 'une', 'prevu', 'faible', 'minimum', 'aide', 'bonjour', 'valeur', 'stocks'}


def detect_language(text):
    """'en' ou 'fr' quand les mots courants du message le disent, sinon None (langue de l'interface)."""
    words = basic(text).split()
    english = sum(word in _EN for word in words)
    french = sum(word in _FR for word in words)
    if english > french:
        return 'en'
    if french > english:
        return 'fr'
    return None
