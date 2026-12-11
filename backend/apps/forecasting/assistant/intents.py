"""Classement des intentions par score : chaque motif trouvé dans le texte normalisé ajoute son poids.

Le texte reçu est celui de `normalize.normalize` (synonymes déjà ramenés à un terme unique).
"""
import re

INTENT_PATTERNS = {
    'COUNT': [
        (r'\bcombien (?:de |d )?(?:produits|articles)\b', 3),
        (r'\bnombre (?:total )?(?:de |d )?(?:produits|articles)\b', 3),
        (r'\bhow many (?:products|articles)\b', 3),
        (r'\btotal (?:des |de )?(?:produits|articles)\b', 3),
    ],
    'STOCK': [
        (r'\bstock\b', 1), (r'\breste\b', 1.5), (r'\bdisponible\b', 1), (r'\bquantite\b', 1),
        (r'\bniveau\b', 0.5), (r'\bhow much\b.*\bhave\b', 1.5),
    ],
    'RUPTURE': [(r'\brupture\b', 2), (r'\bn a plus\b', 2), (r'\ba zero\b|\bstock nul\b|\bzero stock\b|\bvides?\b', 2)],
    'THRESHOLD': [(r'\bsousseuil\b', 2.5), (r'(?:\bsous|\b)seuil d alerte\b', 3), (r'\bseuil\b', 1.5), (r'\breapprovisionner\b', 1.5)],
    'PRODUCTS': [
        (r'\bliste des produits\b|\bcatalogue\b|\ball products\b|\btous les (?:produits|articles)\b', 1.5),
        (r'\baffiche\b|\bmontre\b|\bshow me\b', 0.5), (r'\blist[e]?\b', 0.3), (r'\b(?:produits|articles|products)\b', 0.5),
    ],
    'CATEGORY': [(r'\bcategorie\b', 2)],
    'SUPPLIER': [(r'\bfournisseur\b', 2), (r'\bcoordonnees\b|\bcontact\b', 2), (r'\binfos?\b|\binformations?\b', 0.5)],
    'PREDICTION': [(r'\bprevision\b', 2), (r'\ba venir\b|\bprochains jours\b', 1),
                   (r'\b(?:quel|combien) sera\b|\bsera le stock\b|\bwill (?:the )?stock be\b|\bwill be left\b', 2.5)],
    'TOP_SALES': [(r'\btopventes\b', 3), (r'\btop\b', 2.5), (r'\bmoins vendus?\b|\bvendr?\w* le moins\b|\bleast (?:sold|selling)\b|\bsells? (?:the )?least\b|\bworst sellers?\b', 3)],
    'RECOMMANDATION': [
        (r'\brecommandation\b', 3), (r'\bcommander\b', 2), (r'\bconseils?\b', 2), (r'\breapprovisionnement\b', 2),
    ],
    'STOCK_VALUE': [(r'\bvaleur\b|\bvaut\b|\bworth\b|\bvalue\b|\bvalorisation\b|\bmontant (?:total )?du stock\b', 3)],
    'MOVEMENTS': [((r'\bmouvements?\b|\bmovements?\b|\bhistorique\b|\bentrees?\b|\bsorties?\b'
                    r'|\b(?:est|sont|a ete|ont ete) (?:entres?|sortis?|recus?)\b|\breceived\b|\bshipped\b'), 3)],
    'DORMANT': [
        ((r'\bsans mouvements?\b|\bne bougent pas\b|\bdormants?\b|\bimmobilises?\b|\bhaven t moved\b'
          r'|\bnot moved\b|\brien vendu\b|\bpas vendus?\b|\bpas bouge\b|\bjamais vendus?\b|\bnever sold\b'
          r'|\bimmobiles?\b|\bno sales? for\b|\bnot sold\b|\bsans (?:aucune )?ventes?\b|\baucune vente depuis\b'), 4),
    ],
    'COMPARE': [(r'\bcompar\w*\b|\bpar rapport\b|\bvs\b|\bversus\b|\bevolution\b|\bplus qu au\b', 4)],
    'SALES': [(r'\bventes?\b|\bvendu\b|\bvend\b|\bsales\b|\bsold\b', 1.5), (r'\bchiffreaffaires\b', 3), (r'\bchiffre\b|\bencaisse\w*\b', 2)],
    'PURCHASES': [
        (r'\bcommandes? fournisseur\b|\bbons? de commande\b', 3),
        (r'\bachats?\b|\bachete\b|\bpurchases?\b|\bbought\b', 2.5),
    ],
    'ALERTS': [(r'\balertes?\b|\balerts?\b', 3)],
    'REFUNDS': [(r'\bremboursements?\b|\brembourse\b|\brefunds?\b|\bretours?\b|\breturns?\b', 3)],
    'SUPPLIER_PERF': [
        (r'\bdelais?\b', 3), (r'\bplus vite\b|\blivre (?:le plus |vite|rapidement)|\blivrent\b|\bfastest\b|\brapides?\b', 3), (r'\bvolume\b|\bpar fournisseur\b', 3),
        (r'\b(?:commande|achete) (?:a|chez|aupres)\b', 3),
    ],
    'SHORTAGE_RISK': [
        (r'\bvais je manquer\b|\bvas? manquer\b|\brisquen?t? de manquer\b|\bmanquer de\b', 4),
        (r'\brisques? (?:de )?rupture\b|\bva rupture\b|\bvont rupture\b|\bwill (?:we|it|they) rupture\b|\bat risk\b|\brisks? (?:of )?rupture\b', 4),
        (r'\bsuffira\b|\bsuffire\b|\bsuffisant\b|\benough\b|\bassez de\b|\btiendra\b|\btenir jusqu\b|\blast until\b', 4),
    ],
    'HELP': [
        ((r'\bque sais tu faire\b|\baide\b|\bhelp\b|\bwhat can you do\b|\bbonjour\b|\bbonsoir\b|\bsalut\b|\bhello\b'
          r'|\bquelles questions\b|\bque peux tu\b|\bcomment ca marche\b|\bcomment (?:t )?utiliser\b|\bhow (?:do i|to) use\b'), 3),
    ],
}
_COMPILED = {intent: [(re.compile(p), w) for p, w in patterns] for intent, patterns in INTENT_PATTERNS.items()}
INTENTS = tuple(INTENT_PATTERNS)
EXPLICIT = 1.0  # score à partir duquel le message exprime lui-même une intention


def score(text):
    """Intentions classées par score décroissant : [(intent, score), …], sans les scores nuls."""
    scores = {}
    for intent, patterns in _COMPILED.items():
        total = sum(weight for pattern, weight in patterns if pattern.search(text))
        if total:
            scores[intent] = total
    return sorted(scores.items(), key=lambda item: item[1], reverse=True)


def confidence(ranked):
    """Entre 0 et 1 : force du premier score (plafonnée à 3) multipliée par son avance sur le second."""
    if not ranked:
        return 0.0
    top = ranked[0][1]
    second = ranked[1][1] if len(ranked) > 1 else 0
    return round(min(1.0, top / 3) * top / (top + second), 2)
