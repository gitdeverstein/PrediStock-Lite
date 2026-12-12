from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.db.models import F, Sum
from django.db.models.functions import Round
from rest_framework.exceptions import ValidationError

from apps.catalogue.models import Product, ProduitDv

#: Précision des quantités. SQLite calcule en flottants : sans arrondi, 0,3 - 0,1 - 0,1 vaut moins que 0,1.
QUANTITY_PLACES = 3


def _at_least(queryset, field, needed):
    """Filtre `field >= needed` sur la valeur arrondie, y compris pour un stock déjà dérivé en base."""
    return queryset.annotate(available=Round(field, QUANTITY_PLACES)).filter(available__gte=needed)


def _shift(field, delta):
    return {field: Round(F(field) + delta, QUANTITY_PLACES)}


def apply_movement(movement):
    """Called inside the transaction that inserts the movement (SQLite write lock).

    Conditional database updates prevent lost updates and overdrawn stock without
    relying on select_for_update, which is ineffective on SQLite.
    """
    try:
        qty = Decimal(str(movement.quantity))
    except (InvalidOperation, TypeError, ValueError):
        raise ValidationError({'quantity': 'Quantité invalide.'})
    if not qty.is_finite() or qty == 0:
        raise ValidationError({'quantity': 'La quantité doit être non nulle et finie.'})
    kind = movement.movement_type
    if kind not in dict(movement.TypeMouvement.choices):
        raise ValidationError({'movement_type': 'Type de mouvement invalide.'})
    # Seuls l'ajustement et l'allocation sont signés (une allocation négative désalloue une variante).
    if qty < 0 and kind not in ('ADJUSTMENT', 'ALLOCATION'):
        raise ValidationError({'quantity': 'La quantité doit être positive.'})
    if not movement.produit_id:
        raise ValidationError({'produit': 'Un produit est requis.'})
    if movement.produit_dv_id and not ProduitDv.objects.filter(
        pk=movement.produit_dv_id, product_id=movement.produit_id,
    ).exists():
        raise ValidationError({'produit_dv': 'Cette variante ne correspond pas au produit.'})

    delta = -qty if kind in ('OUT', 'SCRAP') else qty
    if kind == 'ALLOCATION':
        if not movement.produit_dv_id:
            raise ValidationError({'produit_dv': "Une allocation nécessite une variante."})
        if delta > 0:
            product = Product.objects.get(pk=movement.produit_id)
            allocated = ProduitDv.objects.filter(product_id=product.pk).aggregate(total=Sum('nombre'))['total'] or Decimal(0)
            if product.current_stock - allocated < delta:
                raise ValidationError('Stock non alloué insuffisant.')
    else:
        product = Product.objects.filter(pk=movement.produit_id)
        allocated = Decimal(0)
        if delta < 0:
            if not movement.produit_dv_id:
                allocated = ProduitDv.objects.filter(product_id=movement.produit_id).aggregate(total=Sum('nombre'))['total'] or Decimal(0)
                product = _at_least(product, 'current_stock', allocated - delta)
            else:
                product = _at_least(product, 'current_stock', -delta)
        if product.update(**_shift('current_stock', delta)) != 1:
            raise ValidationError('Stock non alloué insuffisant.' if not movement.produit_dv_id and allocated > 0 else 'Stock produit insuffisant.')

    if movement.produit_dv_id:
        variant = ProduitDv.objects.filter(pk=movement.produit_dv_id)
        if delta < 0:
            variant = _at_least(variant, 'nombre', -delta)
        if variant.update(**_shift('nombre', delta)) != 1:
            raise ValidationError('Stock de la variante insuffisant.')


@transaction.atomic
def record_movement(*, movement_type, quantity, **fields):
    """Point d'entrée unique pour enregistrer un mouvement de stock.

    `fields` : produit / produit_id, produit_dv / produit_dv_id, utilisateur, unit_price, reason,
    notes, referrence, date, batch_id, annule… Le stock du produit et de la variante est mis à
    jour (et contrôlé) par `MouvementStock.save` → `apply_movement`, dans la même transaction.
    Les autres modules ne doivent pas appeler `MouvementStock.objects.create` (voir
    `core/test_layering.py`).
    """
    from .models import MouvementStock
    return MouvementStock.objects.create(movement_type=movement_type, quantity=quantity, **fields)


@transaction.atomic
def allocate_stock(product, variant, quantity, user=None, notes=None):
    """Affecte du stock non alloué d'un produit à l'une de ses variantes."""
    return record_movement(
        produit=product, produit_dv=variant, movement_type='ALLOCATION',
        quantity=quantity, utilisateur=user, notes=notes,
    )


@transaction.atomic
def purge_movements():
    """Supprime tous les mouvements (commande de maintenance `purge_transactions`)."""
    from .models import MouvementStock
    MouvementStock.objects.update(annule=None)
    MouvementStock.objects.all().delete()


@transaction.atomic
def cancel_movement(movement, user=None):
    from .models import MouvementStock

    # Acquire the SQLite write lock before reading cancellation state.
    MouvementStock.objects.filter(pk=movement.pk).update(notes=F('notes'))
    movement = MouvementStock.objects.get(pk=movement.pk)
    if movement.annule_id or MouvementStock.objects.filter(annule=movement).exists():
        raise ValidationError('Ce mouvement est déjà annulé ou est une compensation.')
    inverse = {'IN': 'OUT', 'OUT': 'IN', 'RETURN': 'SCRAP', 'SCRAP': 'RETURN',
               'ADJUSTMENT': 'ADJUSTMENT', 'ALLOCATION': 'ALLOCATION'}
    quantity = -movement.quantity if movement.movement_type in ('ADJUSTMENT', 'ALLOCATION') else movement.quantity
    return record_movement(
        annule=movement, produit_id=movement.produit_id, produit_dv_id=movement.produit_dv_id,
        quantity=quantity, movement_type=inverse[movement.movement_type],
        utilisateur=user, unit_price=movement.unit_price, batch_id=movement.batch_id,
        reason=f'Annulation du mouvement #{movement.pk}', referrence=movement.referrence,
    )


def active_movements(reference):
    from .models import MouvementStock
    return MouvementStock.objects.filter(
        referrence=reference, annule__isnull=True, annulation__isnull=True,
    )


@transaction.atomic
def sync_line_movement(line, delivered, user=None):

    # Ligne de vente (ProduitDonneeVente) si elle référence une vente, sinon ligne de bon de commande.
    # Reconnaissance par attribut : `stock` ne doit pas importer `commandes`.
    sale = hasattr(line, 'donnee_vente_id')
    reference = f'SALE-{line.donnee_vente_id}-{line.pk}' if sale else f'BC-LINE-{line.pk}'
    kind = 'OUT' if sale else 'IN'
    active = list(active_movements(reference))
    matches = len(active) == 1 and all((
        active[0].produit_id == line.produit_id,
        active[0].produit_dv_id == line.produit_dv_id,
        active[0].quantity == line.quantite,
        active[0].movement_type == kind,
    ))
    if delivered and matches:
        return
    for movement in active:
        cancel_movement(movement, user)
    if delivered:
        document = line.donnee_vente if sale else line.bon_commande
        record_movement(
            produit_id=line.produit_id, produit_dv_id=line.produit_dv_id,
            utilisateur=user, quantity=line.quantite, movement_type=kind,
            unit_price=line.prix_unitaire, referrence=reference,
            reason=f'Vente {document.numero_vente}' if sale else f'Livraison BC {document.numero_commande}',
            notes=document.type_vente if sale else None,
        )
