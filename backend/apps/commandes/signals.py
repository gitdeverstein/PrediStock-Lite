from decimal import Decimal
from django.db.models.signals import post_delete, post_save, pre_delete
from django.dispatch import receiver

from .models import BonCommande, ContenuDans, DonneeVente, ProduitDonneeVente, Remboursement
from apps.stock.services import sync_line_movement


def recalculate_document_total(document):
    if document is None or not document.pk:
        return
    if not type(document).objects.filter(pk=document.pk).exists():
        return
    total = sum(l.montant_ligne for l in document.lignes.all())
    document.montant_total = max(Decimal('0'), total)
    document.save(update_fields=['montant_total'])


@receiver(post_save, sender=DonneeVente)
def sync_stock_on_sale_payment(sender, instance, **kwargs):
    for line in instance.lignes.all():
        sync_line_movement(line, instance.status == DonneeVente.Status.VALIDE, instance.utilisateur)
    if instance.status == DonneeVente.Status.ANNULE and instance.montant_paye > 0:
        Remboursement.objects.get_or_create(
            source_type=Remboursement.TypeSource.VENTE, source_id=instance.pk,
            defaults={
                'numero_transaction': instance.numero_vente or f'V-{instance.pk}',
                'montant': instance.montant_paye,
                'raison': f'Vente annulée après paiement ({instance.statut_paiement})',
                'notes': f'Remboursement automatique pour la vente {instance.numero_vente}',
            },
        )


@receiver(post_save, sender=BonCommande)
def sync_stock_on_purchase_payment(sender, instance, **kwargs):
    for line in instance.lignes.all():
        sync_line_movement(line, instance.status == BonCommande.Status.LIVRE, instance.utilisateur)
    if instance.status == BonCommande.Status.ANNULE and instance.montant_paye > 0:
        Remboursement.objects.get_or_create(
            source_type=Remboursement.TypeSource.ACHAT, source_id=instance.pk,
            defaults={
                'numero_transaction': instance.numero_commande,
                'montant': instance.montant_paye,
                'raison': f'Achat annulé après paiement ({instance.statut_paiement})',
                'notes': f'Remboursement automatique pour l’achat {instance.numero_commande}',
            },
        )


@receiver(post_save, sender=ProduitDonneeVente)
@receiver(post_save, sender=ContenuDans)
def sync_stock_on_line_save(sender, instance, **kwargs):
    if isinstance(instance, ProduitDonneeVente):
        document = instance.donnee_vente
        delivered = document.status == DonneeVente.Status.VALIDE
    else:
        document = instance.bon_commande
        delivered = document is not None and document.status == BonCommande.Status.LIVRE
    sync_line_movement(instance, delivered, document.utilisateur if document else None)
    recalculate_document_total(document)


@receiver(pre_delete, sender=ProduitDonneeVente)
@receiver(pre_delete, sender=ContenuDans)
def compensate_stock_on_line_delete(sender, instance, **kwargs):
    document = instance.donnee_vente if isinstance(instance, ProduitDonneeVente) else instance.bon_commande
    sync_line_movement(instance, False, document.utilisateur if document else None)


@receiver(post_delete, sender=ProduitDonneeVente)
@receiver(post_delete, sender=ContenuDans)
def recalculate_total_on_line_delete(sender, instance, **kwargs):
    document = instance.donnee_vente if isinstance(instance, ProduitDonneeVente) else instance.bon_commande
    recalculate_document_total(document)
