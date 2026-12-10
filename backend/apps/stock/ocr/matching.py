import logging
from difflib import get_close_matches
from .extraction import FUZZY_MATCH_CUTOFF
logger = logging.getLogger(__name__)

def _get_all_product_names() -> dict:
    """
    Construit un dictionnaire de recherche qui couvre :
      - les Product parents      → clé = product.name.lower()
      - les ProduitDv dérivés    → clé = produitdv.designation.lower()

    Chaque valeur est un dict :
      {
        "type":       "product" | "produitdv",
        "instance":   <Product> | <ProduitDv>,
        "product":    <Product parent>,   # toujours renseigné
      }

    Cela permet à _fuzzy_match_product de retrouver aussi bien "Banane"
    (produit parent) que "Ranjaly" ou "Cavendish" (sous-produits ProduitDv).
    """
    from apps.catalogue.models import Product, ProduitDv

    mapping = {}

    # ── Produits parents ──────────────────────────────────────
    for product in Product.objects.filter(is_active=True):
        key = product.name.strip().lower()
        mapping[key] = {
            "type":     "product",
            "instance": product,
            "product":  product,
        }

    # ── Sous-produits ProduitDv ───────────────────────────────
    for dv in ProduitDv.objects.select_related("product").all():
        key = dv.designation.strip().lower()
        if key:
            mapping[key] = {
                "type":     "produitdv",
                "instance": dv,
                "product":  dv.product,
            }

    logger.info(
        f"Catalogue chargé : {len(mapping)} entrée(s) "
        f"(produits + sous-produits)."
    )
    return mapping


def _fuzzy_match_product(nom_ocr: str, product_names: dict) -> dict | None:
    """
    Cherche nom_ocr dans le catalogue (produits parents + ProduitDv).

    Retourne le dict {"type", "instance", "product"} ou None si rien trouvé.

    Ordre de priorité :
      1. Correspondance exacte
      2. Correspondance floue (difflib, seuil FUZZY_MATCH_CUTOFF)
      3. Inclusion partielle (ex: "Banan" → "Banane")
    """
    if not nom_ocr or not product_names:
        return None

    nom_lower  = nom_ocr.strip().lower()
    candidates = list(product_names.keys())

    # 1. Exact
    if nom_lower in product_names:
        logger.info(f"Correspondance exacte : '{nom_ocr}'")
        return product_names[nom_lower]

    # 2. Flou
    matches = get_close_matches(nom_lower, candidates, n=1, cutoff=FUZZY_MATCH_CUTOFF)
    if matches:
        best = matches[0]
        logger.info(f"Correspondance floue : '{nom_ocr}' → '{best}'")
        return product_names[best]

    # 3. Inclusion partielle
    for candidate in candidates:
        if (nom_lower in candidate or candidate in nom_lower) and len(nom_lower) >= 4:
            logger.info(f"Correspondance partielle : '{nom_ocr}' → '{candidate}'")
            return product_names[candidate]

    logger.warning(f"Aucune correspondance pour '{nom_ocr}'.")
    return None


def _find_or_create_inventaire_line(historique, match: dict, qte_physique: int):
    """
    UPSERT dans la table Inventaire.

    Règle simple et sans ambiguïté :

    - match["type"] == "produitdv"
        → Le PDF mentionne explicitement un sous-produit (ex: "Ranjaly")
        → produit = dv,  produit_cache = None

    - match["type"] == "product"
        → Le PDF mentionne le produit parent (ex: "Banane", "Ciment")
        → On NE passe JAMAIS par les DVs, même s'ils existent
        → produit = None, produit_cache = product.name
        → Cela évite d'écraser les DVs quand le PDF ne les mentionne pas
    """
    from apps.stock.models import Inventaire
    from decimal import Decimal
    from rest_framework.exceptions import ValidationError
    if historique.etat:
        raise ValidationError('Cet inventaire est clôturé.')
    quantity = Decimal(str(qte_physique))
    if not quantity.is_finite() or quantity < 0:
        raise ValidationError('Quantité physique invalide.')

    # ── Cas 1 : ProduitDv identifié directement ──────────────────
    if match["type"] == "produitdv":
        dv = match["instance"]

        existing = Inventaire.objects.filter(
            historique=historique,
            produit=dv,
        ).first()

        if existing:
            existing.quantite_phy = qte_physique
            existing.save(update_fields=["quantite_phy"])
            logger.info(f"UPDATED [dv] '{dv.designation}' phy={qte_physique}")
            return "updated", existing

        inv = Inventaire.objects.create(
            historique=historique,
            produit=dv,
            produit_cache=None,
            quantite_theo=int(dv.nombre or 0),
            quantite_phy=qte_physique,
        )
        logger.info(f"CREATED [dv] '{dv.designation}' phy={qte_physique}")
        return "created", inv

    # ── Cas 2 : Product parent → toujours produit=None + cache ───
    product = match["instance"]

    existing = Inventaire.objects.filter(
        historique=historique,
        produit=None,
        produit_cache=product.name,
    ).first()

    if existing:
        existing.quantite_phy = qte_physique
        existing.save(update_fields=["quantite_phy"])
        logger.info(f"UPDATED [product/cache] '{product.name}' phy={qte_physique}")
        return "updated", existing

    inv = Inventaire.objects.create(
        historique=historique,
        produit=None,
        produit_cache=product.name,
        quantite_theo=int(product.current_stock or 0),
        quantite_phy=qte_physique,
    )
    logger.info(f"CREATED [product/cache] '{product.name}' phy={qte_physique}")
    return "created", inv

