import logging
from decimal import Decimal

from django.db.models.signals import pre_delete
from django.dispatch import receiver
from rest_framework.exceptions import ValidationError

from apps.catalogue.models import Product, ProduitDv
from apps.catalogue.signals import product_created, product_stock_level_set, variant_stock_level_set

from .models import HistoriqueSeuilStock
from .services import record_movement

logger = logging.getLogger(__name__)


@receiver(product_created, dispatch_uid='stock.trace_initial_threshold')
def trace_initial_threshold(sender, product, user, threshold, **kwargs):
    HistoriqueSeuilStock.objects.create(
        produit=product,
        utilisateur=user,
        ancien_seuil=0,
        nouveau_seuil=threshold,
        raison="Création de produit",
    )


@receiver(product_stock_level_set, dispatch_uid='stock.apply_product_stock_level')
def apply_product_stock_level(sender, product, quantity, user, initial=False, **kwargs):
    """`current_stock` fourni à l'API → mouvement IN (stock initial) ou ADJUSTMENT (écart)."""
    target = Decimal(str(quantity))
    if target < 0:
        raise ValidationError({'current_stock': 'Le stock ne peut pas être négatif.'})
    if initial:
        if target:
            record_movement(produit=product, movement_type='IN', quantity=target,
                            utilisateur=user, reason='Stock initial')
        return
    current = Product.objects.values_list('current_stock', flat=True).get(pk=product.pk)
    delta = target - Decimal(str(current))
    if delta:
        record_movement(produit=product, movement_type='ADJUSTMENT', quantity=delta,
                        utilisateur=user, reason='Correction du stock depuis la fiche produit')


@receiver(variant_stock_level_set, dispatch_uid='stock.apply_variant_stock_level')
def apply_variant_stock_level(sender, variant, quantity, user, **kwargs):
    """`nombre` fourni à l'API → mouvement ALLOCATION (signé) entre stock non alloué et variante."""
    target = Decimal(str(quantity))
    if target < 0:
        raise ValidationError({'nombre': 'Le stock de la variante ne peut pas être négatif.'})
    current = ProduitDv.objects.values_list('nombre', flat=True).get(pk=variant.pk)
    delta = target - Decimal(str(current))
    if delta:
        record_movement(produit_id=variant.product_id, produit_dv=variant, movement_type='ALLOCATION',
                        quantity=delta, utilisateur=user,
                        notes=f"Ajustement de l'allocation de « {variant.designation} »")


@receiver(pre_delete, sender='catalogue.Product', dispatch_uid='stock.cleanup_product_history')
def cleanup_product_history(sender, instance, **kwargs):
    # La clé étrangère HistoriqueSeuilStock.produit est en DO_NOTHING : sans ce nettoyage,
    # la suppression d'un produit laisserait des lignes orphelines (les mouvements, eux,
    # passent en SET_NULL via la cascade Django).
    HistoriqueSeuilStock.objects.filter(produit=instance).delete()
