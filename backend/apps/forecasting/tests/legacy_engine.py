"""Moteur de compréhension d'origine (ex-apps/forecasting/nlp_engine.py), conservé uniquement comme référence
« avant refonte » pour `manage.py evaluer_chat --engine legacy`. Sa partie SQL a été retirée."""
import re


class NLPEngine:

    INTENTS = {
        "STOCK": [
            "stock", "quantité", "quantite", "reste", "disponible",
            "en stock", "niveau de stock", "niveau"
        ],
        "RUPTURE": [
            "rupture", "ruptures", "rupture de stock", "en rupture",
            "manque", "épuisé", "épuisés", "plus de stock",
            "stock critique", "alerte stock"
        ],
        "THRESHOLD": [
            "seuil", "seuils", "sous le seuil", "en dessous du seuil",
            "stock minimum", "stock min", "inférieur au seuil",
            "sous seuil", "alerte", "alertes", "en alerte",
            "stock bas", "bas stock", "stock faible",
        ],
        "COUNT": [
            "combien", "nombre total", "total de produits",
            "combien y a-t-il", "en tout",
        ],
        "PRODUCTS": [
            "produit", "produits", "liste", "catalogue", "inventaire",
            "liste des produits", "tous les produits", "afficher les produits",
            "quels sont les produits", "montrer les produits"
        ],
        "CATEGORY": [
            "catégorie", "categorie", "type", "famille", "gamme"
        ],
        "SUPPLIER": [
            "fournisseur", "fournisseurs", "qui fournit",
            "délai", "lead time", "approvisionnement", "infos sur le fournisseur",
            "informations fournisseur", "livraison"
        ],
        "PREDICTION": [
            "prédiction", "prediction", "prévision", "prevision",
            "prévoir", "prévu", "stock prévu", "à venir",
            "dans les prochains jours", "prochainement"
        ],
        "TOP_SALES": [
            "top ventes", "top produits", "meilleures ventes",
            "plus vendus", "les plus vendus", "best seller",
            "ventes", "chiffre", "revenus"
        ],
        "RECOMMANDATION": [
            "recommandation", "recommandations", "recommander",
            "conseil", "suggestions", "à importer", "à exporter"
        ],
    }

    NON_SQL_PATTERNS = [
        r"^(ah|ok|oui|non|merci|bonjour|bonsoir|salut|super|bien|parfait)[\s!?.]*$",
        r"^(ah bon|d'accord|je vois|compris|entendu)[\s!?.]*$",
        r"^\?+$",
        r"^(pourquoi|comment|qu'est-ce|explique|aide|help)\b",
    ]

    @staticmethod
    def is_conversational(message: str) -> bool:
        msg = message.strip().lower()
        if len(msg) < 20:
            for pattern in NLPEngine.NON_SQL_PATTERNS:
                if re.match(pattern, msg, re.IGNORECASE):
                    return True
        return False

    @staticmethod
    def detect_intent(message: str) -> str | None:
        msg = message.lower().strip()
        priority = [
            "COUNT", "RUPTURE", "THRESHOLD", "TOP_SALES", "RECOMMANDATION",
            "PREDICTION", "SUPPLIER", "CATEGORY", "STOCK", "PRODUCTS"
        ]
        for intent in priority:
            for p in NLPEngine.INTENTS[intent]:
                if p in msg:
                    return intent
        return None

    # ── Extraction produit (exact) ──────────────────────────────────
    @staticmethod
    def extract_product(message: str, products) -> str | None:
        msg = message.lower()
        for product in sorted(products, key=len, reverse=True):
            if product.lower() in msg:
                return product
        return None

    # ── Extraction produit avec tolérance fautes de frappe ──────────
    @staticmethod
    def extract_product_fuzzy(message: str, products) -> str | None:
        # 1. Exact d'abord
        exact = NLPEngine.extract_product(message, products)
        if exact:
            return exact

        # 2. Levenshtein sur chaque mot du message
        words = re.findall(r'\b\w{3,}\b', message.lower())
        best_match = None
        best_score = 999

        for word in words:
            for product in products:
                prod_lower = product.lower()
                dist = NLPEngine._levenshtein(word, prod_lower)
                threshold = max(1, len(prod_lower) // 5)
                if dist <= threshold and dist < best_score:
                    best_score = dist
                    best_match = product

        return best_match

    @staticmethod
    def _levenshtein(s1: str, s2: str) -> int:
        if len(s1) > len(s2):
            s1, s2 = s2, s1
        distances = range(len(s1) + 1)
        for i2, c2 in enumerate(s2):
            distances_ = [i2 + 1]
            for i1, c1 in enumerate(s1):
                if c1 == c2:
                    distances_.append(distances[i1])
                else:
                    distances_.append(1 + min(distances[i1], distances[i1 + 1], distances_[-1]))
            distances = distances_
        return distances[-1]

    # ── Extraction fournisseur ──────────────────────────────────────
    @staticmethod
    def extract_supplier_fuzzy(message: str, suppliers) -> str | None:
        msg = message.lower()

        # 1. Match exact
        for s in sorted(suppliers, key=len, reverse=True):
            if s.lower() in msg:
                return s

        # 2. Levenshtein sur chaque mot
        words = re.findall(r'\b\w{3,}\b', msg)
        best_match = None
        best_score = 999

        for word in words:
            for supplier in suppliers:
                sup_lower = supplier.lower()
                dist = NLPEngine._levenshtein(word, sup_lower)
                threshold = max(1, len(sup_lower) // 4)
                if dist <= threshold and dist < best_score:
                    best_score = dist
                    best_match = supplier

        return best_match
