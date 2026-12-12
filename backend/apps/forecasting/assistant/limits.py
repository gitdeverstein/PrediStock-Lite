"""Ce que le chat ne doit pas traiter comme une question normale : répondre à côté serait pire que le dire.

`issue` rend (code, détail) ou None. Les textes sont sur la forme de base du message (`normalize.basic`).
"""
import re

from .normalize import basic

_POLITE = r'(?:(?:peux tu|pouvez vous|tu peux|est ce que tu peux|can you|could you|please|stp|svp|merci de|je veux|je voudrais|i want to) )*'
_ACTION = re.compile(
    rf'^{_POLITE}(?:supprime[rz]?|efface[rz]?|ajoute[rz]?|cree[rz]?|modifie[rz]?|change[rz]?|annule[rz]?|enregistre[rz]?'
    r'|mets a jour|mettre a jour|delete|remove|add|create|update|edit|cancel)\b')
# Demandes reconnues pour être refusées clairement, plutôt que de répondre « je n'ai pas compris ».
_WHY = r'^(?:pourquoi|why)\b'
_REFUSED = (
    ('thanks', re.compile(r'^(?:(?:super|parfait|ok) )?(?:merci(?: beaucoup| bien)?|thanks?(?: you)?(?: very much)?)$')),
    ('profit', re.compile(r'\b(?:benefices?|marges?|profits?|margins?)\b')),
    ('out_of_scope', re.compile(r'\b(?:meteo|weather|blague|joke|actualites?|news|recipe)\b')),
)
_YEAR = re.compile(r'\b((?:19|20)\d\d)\b')
_REFERENCE = re.compile(r'\b(?:son|sa|ses|its|ce produit|this product)\b')

# Tournures qui annoncent un nom : le groupe capturé est ce que la personne a cité.
_SUBJECT = [re.compile(pattern) for pattern in (
    r'\b(?:stock|prix|ventes?|fournisseur|mouvements?|previsions?) (?:actuel )?(?:de|du|d|des|pour|sur) (.+)$',
    r'\bmanquer (?:de|d|du) (.+)$',
    r'\breste (?:t il |il )?(?:de la|de|du|des|d) (.+)$',
    r'\bcombien (?:de|d) (.+?) (?:il )?(?:reste|avons|a t on|on a)\b',
    r'\b(?:stock|price|supplier|sales|forecast) (?:of|for) (.+)$',
    r'\brun(?:ning)? out of (.+)$',
    r'\bhow (?:much|many) (.+?) (?:do|is|are|have)\b',
)]
# Déterminants qui précèdent un nom : retirés avant de juger ce qui a été cité.
_DETERMINERS = frozenset('a l la le les un une de du d des au aux the an'.split())
# Une période en fin de groupe (« licorne la semaine prochaine ») ne fait pas partie du nom cité.
_TIME = frozenset('''next last this coming past week weeks month months year years quarter day days today tomorrow
yesterday now currently in the semaine semaines mois annee annees jour jours journee aujourd hui demain hier prochain
prochaine prochains prochaines dernier derniere derniers dernieres ce cette ces en moment actuellement pour de du la le
les'''.split())
# Mots courants qui ne désignent pas un produit, un fournisseur ou une catégorie.
# Un seul d'entre eux dans le groupe cité, et ce n'est pas tenu pour un nom : se taire vaut mieux qu'un faux « introuvable ».
_GENERIC = frozenset("""
a actuel actuelle actuellement annee argent article articles aujourd au aux avec avons bas catalogue categorie categories
ce cette chaque client clients combien commande commandes d dans de dernier derniere derniers des disponible du en encore
entrees epuises est et faible fournisseur fournisseurs globale hier hui il jour jours l la le les lundi maintenant marchandise
marchandises mes min minimum moins mois mon mouvements nos notre on pas passe passee plait plus pour prevision previsions
prix prochain prochaine prochains produit produits qui reste restant risquent rupture s sans seuil semaine sorties sous stock
stp sur svp t tous total tout toute toutes un une valeur vendu vendus vente ventes vous demain manquer manque
all and any current day days each have it items last left month my next now of our please product products remaining sold
stock supplier that the there this today tomorrow value we week year yesterday
recent recents recente recentes dernieres latest par rapport compare comparee comparees comparer comparaison compared against
versus vs avant entre periode trimestre
journee journees semaines jours annees trimestre semestre quinzaine weekend matin soir fin debut boutique magasin depot
entrepot entreprise societe commerce ma ses ces quelques plusieurs moyen moyenne totaux general vente journaliere
journalier quotidien quotidienne hebdomadaire mensuel mensuelle annuel annuelle detail gros caisse recemment dernierement
prochaines dernieres recette recettes quarter weeks months years days store shop warehouse business company average
these those past coming few recently lately daily weekly monthly yearly
janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre january february march april may june
july august september october november december
""".split())


def _unknown_name(text, index):
    """Nom cité mais introuvable, ou None. Prudent : un mot proche d'un nom connu n'est jamais déclaré inconnu."""
    for pattern in _SUBJECT:
        found = pattern.search(text)
        if not found:
            continue
        words = re.split(r'\b(?:est|sont|is|are|was|were)\b', found.group(1))[0].split()   # « licorne est bas »
        while words and (words[-1] in _TIME or words[-1].isdigit()):
            words.pop()
        words = [word for word in words if word not in _DETERMINERS and not word.isdigit()]
        if 0 < len(words) <= 4 and not any(word in _GENERIC or index.close_words(word) for word in words):
            return ' '.join(words)
    return None


def asks_why(text):
    return bool(re.search(_WHY, text))


def _limit(text, entities, follow_up, index, today):
    """(code, détail) ou None ; le code désigne le texte à afficher."""
    if _ACTION.search(text):
        return 'action', None
    for code, pattern in _REFUSED:
        if pattern.search(text):
            return code, None
    outside = text
    for kind in ('product', 'supplier', 'category'):
        if kind in entities:
            outside = outside.replace(basic(entities[kind]), ' ')   # « Savon 2000 » n'est pas une année
    years = [year for year in _YEAR.findall(outside) if int(year) != today.year]
    if years:
        return 'year', years[0]
    if any(kind in entities for kind in ('product', 'supplier', 'category')):
        return None
    if follow_up and _REFERENCE.search(text):
        return 'which_product', None
    name = _unknown_name(text, index)
    return ('unknown_name', name) if name else None


def issue(text, entities, follow_up, index, today):
    """(code, détail) à dire plutôt que de répondre à côté, ou None.
    « pourquoi » vient après les autres limites : un nom inconnu ou une autre année se disent d'abord."""
    return _limit(text, entities, follow_up, index, today) or (('why', None) if asks_why(text) else None)
