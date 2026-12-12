"""Ce que le mode `replace` efface, modèle par modèle (liste validée). Tout le reste est conservé.

Suppression directe, sans signaux : les signaux métier recréeraient des mouvements et des remboursements.
L'ordre va des lignes vers les référentiels.
"""
from apps.catalogue.models import Category, Product, ProductBatch, ProductImage, ProduitDv, Supplier
from apps.commandes.models import (BonCommande, ContenuDans, DonneeVente, ProduitDonneeVente, Remboursement,
                                   TransactionPaiement)
from apps.core.models import BackgroundJob
from apps.forecasting.models import (DataImport, ExecutionPipeline, ForecastRun, ImportRow, Modele, Prediction,
                                     Recommandation, RuptureStock)
from apps.notifications.models import Alerte, Notification
from apps.stock.models import HistoriqueInventaire, HistoriqueSeuilStock, Inventaire, MouvementStock

#: Traitements dont les résultats citent des produits effacés. Les autres (dont l'import en cours) restent.
ERASED_JOB_KINDS = ('ocr', 'forecast', 'import')
#: Les alertes système (sauvegarde échouée…) ne sont pas des données métier.
KEPT_NOTIFICATION_TYPE = 'Système'


def targets():
    """[(libellé, ensemble à supprimer)] dans l'ordre de suppression."""
    return [
        ('Paiements', TransactionPaiement.objects.all()),
        ('Remboursements', Remboursement.objects.all()),
        ('Lignes de vente', ProduitDonneeVente.objects.all()),
        ('Lignes d’achat', ContenuDans.objects.all()),
        ('Ventes', DonneeVente.objects.all()),
        ('Achats', BonCommande.objects.all()),
        ('Lignes d’inventaire', Inventaire.objects.all()),
        ('Inventaires', HistoriqueInventaire.objects.all()),
        ('Historique des seuils', HistoriqueSeuilStock.objects.all()),
        ('Mouvements de stock', MouvementStock.objects.all()),
        ('Recommandations appliquées', Recommandation.utilisateurs_appliquants.through.objects.all()),
        ('Recommandations', Recommandation.objects.all()),
        ('Prévisions', Prediction.objects.all()),
        ('Ruptures prévues', RuptureStock.objects.all()),
        ('Modèles de prévision', Modele.objects.all()),
        ('Exécutions de prévision', ForecastRun.objects.all()),
        ('Lignes d’import', ImportRow.objects.all()),
        ('Exécutions d’import', ExecutionPipeline.objects.all()),
        ('Fichiers d’import', DataImport.objects.all()),
        ('Alertes', Alerte.objects.all()),
        ('Notifications', Notification.objects.exclude(type_notification=KEPT_NOTIFICATION_TYPE)),
        ('Traitements', BackgroundJob.objects.filter(kind__in=ERASED_JOB_KINDS)),
        ('Liens produits-fournisseurs', Supplier.products.through.objects.all()),
        ('Images de produit', ProductImage.objects.all()),
        ('Lots', ProductBatch.objects.all()),
        ('Variantes', ProduitDv.objects.all()),
        ('Produits', Product.objects.all()),
        ('Fournisseurs', Supplier.objects.all()),
        ('Catégories', Category.objects.all()),
    ]


def labels():
    """{clé stable du modèle: libellé}."""
    return {queryset.model._meta.label_lower: label for label, queryset in targets()}


def erase_counts():
    counts = {queryset.model._meta.label_lower: queryset.count() for _, queryset in targets()}
    return {key: count for key, count in counts.items() if count}


def erase():
    """À appeler dans une transaction. Renvoie les nombres supprimés."""
    erased = {}
    for _, queryset in targets():
        count = queryset._raw_delete(queryset.db)
        if count:
            erased[queryset.model._meta.label_lower] = count
    return erased
