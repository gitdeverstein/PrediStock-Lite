import logging
logger = logging.getLogger(__name__)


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
