"""Classement des intentions par score : chaque motif trouvé dans le texte normalisé ajoute son poids.

Le texte reçu est celui de `normalize.normalize` (synonymes déjà ramenés à un terme unique).
"""
import re

INTENT_PATTERNS = {
    'COUNT': [
        (r'\bcombien (?:de |d )?(?:produits|articles)\b', 3),
        (r'\bnombre (?:total )?(?:de |d )?(?:produits|articles)\b', 3),
        (r'\bhow many (?:products|articles)\b', 3),
        (r'\bnumber of (?:active )?(?:products|articles)\b', 3),
        (r'\btotal (?:des |de )?(?:produits|articles)\b', 3),
    ],
    'STOCK': [
        (r'\bstock\b', 1), (r'\breste\b', 1.5), (r'\bdisponible\b', 1), (r'\bquantite\b', 1),
        (r'\bniveau\b', 0.5), (r'\bhow much\b.*\bhave\b', 1.5),
        (r'\bleft\b|\bremaining\b|\bon hand\b|\bin stock\b|\bstill have\b', 1.5),
    ],
    'RUPTURE': [(r'\brupture\b', 2), (r'\bn a plus\b', 2), (r'\ba zero\b|\bstock nul\b|\bzero stock\b|\bvides?\b', 2)],
    'THRESHOLD': [(r'\bsousseuil\b', 2.5), (r'(?:\bsous|\b)seuil d alerte\b', 3), (r'\bseuil\b', 1.5), (r'\breapprovisionner\b', 1.5)],
    'PRODUCTS': [
        (r'\bliste des produits\b|\bcatalogue\b|\ball products\b|\btous les (?:produits|articles)\b', 1.5),
        (r'\baffiche\b|\bmontre\b|\bshow me\b', 0.5), (r'\blist[e]?\b', 0.3), (r'\b(?:produits|articles|products)\b', 0.5),
    ],
    'CATEGORY': [(r'(?<!dans la )(?<!de la )\bcategorie\b', 2)],   # « dans la catégorie X » est un filtre
    'SUPPLIER': [(r'\bfournisseur\b', 2), (r'\bfournisseur (?:est ce qu )?(?:on |nous |je )?achet\w*', 2), (r'\bcoordonnees\b|\bcontact\b', 2), (r'\binfos?\b|\binformations?\b', 0.5)],
    'PREDICTION': [(r'\bprevision\b', 2), (r'\ba venir\b|\bprochains jours\b', 1),
                   (r'\bon aura\b|\bnous aurons\b|\bil y aura\b|\bwill we have\b|\bwe will have\b', 2.5),
                   (r'\b(?:quel|combien) sera\b|\bsera le stock\b|\bwill (?:the )?stock be\b|\bwill be left\b', 2.5)],
    'TOP_SALES': [(r'\btopventes\b', 3), (r'\btop\b', 2.5), (r'\bmoins vendus?\b|\bvendr?\w* le moins\b|\bleast (?:sold|selling)\b|\bsells? (?:the )?least\b|\bworst sellers?\b', 3)],
    'RECOMMANDATION': [
        ((r'\b(?:reapprovisionner|restock|commander|order)\b.*\b(?:priorit\w*|en premier|d abord|first)\b'
          r'|\bpriorit\w*\b.*\b(?:reapprovisionn\w*|restock)\b'), 4),
        (r'\brecommandation\b|\bconseill\w*\b', 3), (r'\bcommander\b', 2), (r'\bracheter\b|\brestock\b|\bre stock\b|\bpasser commande\b|\bplace an order\b|\bto order\b|\bshould (?:i|we) order\b|\ba commander\b', 2.5), (r'\bconseils?\b', 2), (r'\breapprovisionnement\b', 2),
    ],
    'STOCK_VALUE': [(r'\bargent (?:immobilise|investi|bloque)\b|\bcapital (?:immobilise|investi)\b|\bmoney (?:tied|invested)\b', 5),
                    (r'\bvaleur\b|\bvaut\b|\bworth\b|\bvalue\b|\bvalorisation\b|\bmontant (?:total )?du stock\b', 3)],
    'MOVEMENTS': [((r'\bmouvements?\b|\bmovements?\b|\bhistorique\b|\bentrees?\b|\bsorties?\b'
                    r'|\b(?:est|sont|a ete|ont ete) (?:entres?|sortis?|recus?)\b|\breceived\b|\bshipped\b'), 3)],
    'DORMANT': [
        ((r'\bsans mouvements?\b|\bne bougent pas\b|\bne tournent pas\b|\bn ont pas ete vendus?\b|\bnon vendus?\b|\bdormants?\b|\bimmobilises?\b|\bhaven t moved\b'
          r'|\bnot moved\b|\brien vendu\b|\bpas vendus?\b|\bpas bouge\b|\bdorment\b|\bjamais sortis?\b|\bjamais vendus?\b|\bnever sold\b'
          r'|\bimmobiles?\b|\bne se vend(?:ent)? pas\b|\b(?:hasn|haven|didn|hadn) t (?:sold|sell|moved)\b|\bno sales? for\b|\bnot sold\b|\bsans (?:aucune )?ventes?\b|\baucune vente depuis\b'), 4),
    ],
    'COMPARE': [(r'\bcompar\w*\b|\bpar rapport\b|\bvs\b|\bversus\b|\bevolution\b|\bplus qu au\b', 4),
                (r'\bvendus? (?:plus|moins) qu\w*\b|\bventes? (?:ont (?:elles )?|a |sont (?:elles )?en )?(?:augment|baiss|diminu|progress|hausse)\w*'
                 r'|\bsell more than\b|\bsold more\b|\bsales (?:are |have |did )?(?:up\b|down\b|increas|decreas|drop)\w*', 4)],
    'SALES': [(r'^(?!.*\b(?:top|topventes|retours?|rembours\w*|refunds?|returns?)\b).*'
              r'\b(?:ventes?|sales|sold)\b.*\b(?:du|from|of|for) (?:fournisseur|supplier)\b', 2),
              (r'\bventes?\b|\bvendu\b|\bvend\b|\bsales\b|\bsold\b|\bsell\b', 1.5), (r'\bchiffreaffaires\b', 3), (r'\bchiffre\b|\bencaisse\w*\b', 2)],
    'PURCHASES': [
        (r'\bcommandes? en attente\b|\bpending (?:purchase )?orders?\b', 2.5),
        (r'\bcommandes? fournisseur\b|\bbons? de commande\b', 3),
        (r'\bdepenses?\b|\bspend\w*\b|\bspent\b', 2.5),
        (r'\bcommandes? (?:\w+ ){0,2}(?:aux|a|chez) fournisseurs?\b', 4),
        (r'\bachats?\b|\bachete\b|\bpurchases?\b|\bbought\b', 2.5),
    ],
    'ALERTS': [(r'\balertes?\b|\balerts?\b|\bavertissements?\b|\bwarnings?\b', 3)],
    'REFUNDS': [(r'\bremboursements?\b|\brembourse\w*\b|\brefunds?\b|\bretours?\b|\breturns?\b', 3)],
    'SUPPLIER_PERF': [
        (r'\bdelais?\b', 3), (r'\bplus vite\b|\blivre (?:le plus |vite|rapidement)|\blivrent\b|\bfastest\b|\brapides?\b', 3), (r'\bvolume\b|\bpar fournisseur\b', 3), (r'\bplus lents?\b|\bslowest\b|\bponctuel\w*\b|\bfiables?\b|\bfiabilite\b|\breliab\w*\b|\bon time\b', 3),
        (r'\b(?:commande|achete) (?:a|chez|aupres)\b', 3),
    ],
    'SHORTAGE_RISK': [
        (r'\bva t on (?:etre )?rupture\b|\bbientot rupture\b|\bserons? (?:nous|on) rupture\b|\bva t (?:il|elle|on) manquer\b|\bpenurie\b|\bshortage\b|\bs epuiser\b|\bepuisement\b|\bvont manquer\b|\bvais je manquer\b|\bvas? manquer\b|\brisquen?t? de manquer\b|\bmanquer de\b', 4),
        (r'\brisques? (?:de )?rupture\b|\bva rupture\b|\bvont rupture\b|\bwill (?:we|it|they) rupture\b|\bat risk\b|\brisks? (?:of )?rupture\b', 4),
        (r'\bsuffira\b|\bsuffire\b|\bsuffisant\b|\benough\b|\bassez de\b|\btiendra\b|\btenir jusqu\b|\blast until\b', 4),
    ],
    'HELP': [
        ((r'\bque sais tu faire\b|\baide\b|\bhelp\b|\bwhat can you do\b|\bbonjour\b|\bbonsoir\b|\bsalut\b|\bhello\b|\bhi\b|\bhey\b|\bce que tu peux\b|\bwhat you can do\b'
          r'|\bquelles questions\b|\bque peux tu\b|\bcomment (?:ca|cela) marche\b|\bcomment (?:t )?utiliser\b|\bhow (?:do i|to) use\b'), 3),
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
