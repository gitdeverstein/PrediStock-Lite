"""Une requête ORM en lecture seule par intention ; aucune chaîne SQL construite à partir du texte.

Chaque fonction reçoit l'`Understanding` et l'utilisateur, et rend (colonnes, lignes) avec au plus LIMIT lignes.
Ventes, achats et remboursements ne sont lus que par apps.core.access (mêmes règles que l'API).
"""
from django.db.models import (
    Case,
    Count,
    DecimalField,
    ExpressionWrapper,
    F,
    IntegerField,
    Min,
    Q,
    Sum,
    Value,
    When,
)
from django.utils import timezone

from apps.catalogue.models import Category, Product, Supplier
from apps.core import access
from apps.forecasting.models import Prediction, Recommandation

from .periods import bounds

LIMIT = 30
TOP_DEFAULT = 10


def _today():
    return timezone.localdate()


def _active_products(u):
    products = Product.objects.filter(is_active=True)
    if 'product' in u.ids:
        products = products.filter(pk=u.ids['product'])
    if 'category' in u.ids:
        products = products.filter(category_id=u.ids['category'])
    if 'supplier' in u.ids:
        products = products.filter(supplier_id=u.ids['supplier'])
    return products


def count(u, user):
    return ['Nombre total de produits actifs'], [(Product.objects.filter(is_active=True).count(),)]


def stock(u, user):
    products = _active_products(u)
    status = Case(When(current_stock__lt=F('stock_threshold'), then=Value('Attention - sous le seuil')), default=Value('OK'))
    rows = products.annotate(status=status).order_by('current_stock', 'name').values_list(
        'name', 'current_stock', 'stock_threshold', 'status')[:LIMIT]
    return ['Produit', 'Stock actuel', 'Seuil minimum', 'Statut'], list(rows)


def rupture(u, user):
    empty = list(_active_products(u).filter(current_stock__lte=0).order_by('name')
                 .values_list('name', 'current_stock', 'stock_threshold')[:LIMIT])
    rows = [(name, stock_now, threshold, 'Stock épuisé') for name, stock_now, threshold in empty]
    seen = {row[0] for row in rows}
    predicted = Prediction.objects.filter(rupture=True, date_prediction__gte=_today(), product__is_active=True)
    if 'product' in u.ids:
        predicted = predicted.filter(product_id=u.ids['product'])
    predicted = (predicted.values('product__name', 'product__stock_threshold')
                 .annotate(stock=Min('stock_prevu'), first=Min('date_prediction')).order_by('product__name')[:LIMIT])
    rows += [(p['product__name'], p['stock'], p['product__stock_threshold'], f"Rupture prévue le {p['first']:%d/%m/%Y}")
             for p in predicted if p['product__name'] not in seen]
    return ['Produit', 'Stock actuel', 'Seuil minimum', 'Statut'], sorted(rows, key=lambda row: row[0])[:LIMIT]


def threshold(u, user):
    gap = ExpressionWrapper(F('stock_threshold') - F('current_stock'), output_field=DecimalField(max_digits=12, decimal_places=2))
    rows = (_active_products(u).filter(current_stock__lt=F('stock_threshold')).annotate(gap=gap)
            .order_by('-gap', 'name').values_list('name', 'current_stock', 'stock_threshold', 'gap')[:LIMIT])
    return ['Produit', 'Stock actuel', 'Seuil minimum', 'Écart'], list(rows)


def products(u, user):
    rows = (_active_products(u).order_by('name')
            .values_list('name', 'category__name', 'current_stock', 'price')[:LIMIT])
    return ['Produit', 'Catégorie', 'Stock', 'Prix (Ar)'], list(rows)


def category(u, user):
    if 'product' in u.ids:
        rows = Product.objects.filter(pk=u.ids['product']).values_list('name', 'category__name')
        return ['Produit', 'Catégorie'], list(rows)
    active = Q(product__is_active=True)
    rows = (Category.objects.annotate(n=Count('product', filter=active), total=Sum('product__current_stock', filter=active))
            .order_by('-n', 'name').values_list('name', 'n', 'total')[:LIMIT])
    return ['Catégorie', 'Nombre de produits', 'Stock total'], list(rows)


def supplier(u, user):
    if 'product' in u.ids and 'supplier' not in u.ids:
        rows = Product.objects.filter(pk=u.ids['product']).values_list('name', 'supplier__name', 'supplier__lead_time')
        return ['Produit', 'Fournisseur', 'Délai (jours)'], list(rows)
    suppliers = Supplier.objects.all()
    if 'supplier' in u.ids:
        suppliers = suppliers.filter(pk=u.ids['supplier'])
    rows = (suppliers.annotate(n=Count('product', filter=Q(product__is_active=True)))
            .order_by(F('lead_time').asc(nulls_last=True), 'name').values_list('name', 'lead_time', 'n')[:LIMIT])
    return ['Fournisseur', 'Délai (jours)', 'Produits fournis'], list(rows)


def prediction(u, user):
    today = _today()
    predictions = Prediction.objects.filter(date_prediction__gte=today, product__is_active=True)
    period = bounds(u.entities.get('period'), today)
    if period:
        predictions = predictions.filter(date_prediction__range=(max(period[0], today), period[1]))
    if 'product' in u.ids:
        predictions = predictions.filter(product_id=u.ids['product'])
    status = Case(When(rupture=True, then=Value('Rupture prévue')), default=Value('OK'))
    rows = (predictions.annotate(status=status).order_by('date_prediction', 'stock_prevu', 'product__name')
            .values_list('product__name', 'date_prediction', 'stock_prevu', 'status')[:LIMIT])
    return ['Produit', 'Date', 'Stock prévu', 'Statut'], list(rows)


def top_sales(u, user):
    """Ventes livrées par produit, limitées aux ventes que l'utilisateur peut lire."""
    amount = ExpressionWrapper(F('quantite') * F('prix_unitaire') - F('remise_applique'),
                               output_field=DecimalField(max_digits=18, decimal_places=2))
    lines = access.visible_sale_lines(user).filter(donnee_vente__status='Livré', produit__isnull=False)
    period = bounds(u.entities.get('period'), _today())
    if period:
        lines = lines.filter(donnee_vente__date_vente__date__range=period)
    if 'category' in u.ids:
        lines = lines.filter(produit__category_id=u.ids['category'])
    ordering = ('quantity', 'produit_id') if u.entities.get('order') == 'asc' else ('-quantity', 'produit_id')
    size = min(max(int(u.entities.get('n') or TOP_DEFAULT), 1), LIMIT)
    rows = (lines.values('produit_id', 'produit__name').annotate(quantity=Sum('quantite'), amount=Sum(amount))
            .order_by(*ordering)[:size])
    return ['Produit', 'Quantité vendue', 'Montant des lignes'], [(r['produit__name'], r['quantity'], r['amount']) for r in rows]


def recommandation(u, user):
    recommendations = Recommandation.objects.filter(product__isnull=False)
    if 'product' in u.ids:
        recommendations = recommendations.filter(product_id=u.ids['product'])
    rank = Case(When(priority='HAUTE', then=1), When(priority='MOYENNE', then=2), default=3, output_field=IntegerField())
    status = Case(When(est_applique=True, then=Value('Appliquée')), default=Value('En attente'))
    rows = (recommendations.annotate(rank=rank, status=status)
            .order_by('rank', F('date_prediction').asc(nulls_last=True), 'pk')
            .values_list('product__name', 'type_recommandation', 'quantite_suggeree', 'priority', 'date_prediction', 'status')[:LIMIT])
    return ['Produit', 'Type', 'Quantité suggérée', 'Priorité', 'Date', 'Statut'], list(rows)


QUERIES = {
    'COUNT': count, 'STOCK': stock, 'RUPTURE': rupture, 'THRESHOLD': threshold, 'PRODUCTS': products,
    'CATEGORY': category, 'SUPPLIER': supplier, 'PREDICTION': prediction, 'TOP_SALES': top_sales,
    'RECOMMANDATION': recommandation,
}


def run(u, user):
    """(colonnes, lignes) pour l'intention comprise, ou None si elle n'a pas encore de requête."""
    query = QUERIES.get(u.intent)
    return query(u, user) if query else None
