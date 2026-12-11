"""Une requête ORM en lecture seule par intention ; aucune chaîne SQL construite à partir du texte.

Chaque fonction reçoit l'`Understanding`, l'utilisateur et la date du jour, et rend un `Result` :
des clés de colonnes (traduites par responses), au plus LIMIT lignes, un résumé chiffré pour le texte
et, quand il n'y a rien, la raison : `no_match` (rien pour cette question) ou `no_data` (aucune donnée de ce type).
Ventes, achats et remboursements ne sont lus que par apps.core.access ; les alertes par notifications.selectors.
"""
from dataclasses import dataclass, field
from datetime import timedelta
from decimal import Decimal

from django.db.models import (
    Case,
    Count,
    DecimalField,
    Exists,
    ExpressionWrapper,
    F,
    IntegerField,
    Max,
    Min,
    OuterRef,
    Q,
    Sum,
    Value,
    When,
)
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.catalogue.models import Category, Product, Supplier
from apps.core import access
from apps.forecasting.models import Prediction, Recommandation
from apps.notifications.selectors import visible_alerts
from apps.stock.models import MouvementStock

from .periods import bounds

LIMIT = 30
TOP_DEFAULT = 10
DORMANT_DEFAULT = 30
RISK_HORIZON = 30
DELAY_SAMPLE = 5000
MONEY = DecimalField(max_digits=18, decimal_places=2)
DELIVERED = 'Livré'


@dataclass
class Result:
    columns: list
    rows: list
    truncated: bool = False
    summary: dict = field(default_factory=dict)
    empty_reason: str | None = None   # no_match | no_data
    link: str | None = None


def _take(queryset):
    """LIMIT lignes, et s'il en existe d'autres au-delà."""
    rows = list(queryset[:LIMIT + 1])
    return rows[:LIMIT], len(rows) > LIMIT


def _result(columns, rows, truncated=False, *, link=None, summary=None, no_data=False):
    reason = None if rows else ('no_data' if no_data else 'no_match')
    return Result(columns, rows, truncated, summary or {}, reason, link)


def _product_link(u, default):
    return f"/product/{u.ids['product']}" if 'product' in u.ids else default


def _period(u, today, default=None):
    code = u.entities.get('period') or default
    return code, bounds(code, today)


def _active_products(u):
    products = Product.objects.filter(is_active=True)
    if 'product' in u.ids:
        products = products.filter(pk=u.ids['product'])
    if 'category' in u.ids:
        products = products.filter(category_id=u.ids['category'])
    if 'supplier' in u.ids:
        products = products.filter(supplier_id=u.ids['supplier'])
    return products


def _future_predictions(today):
    return Prediction.objects.filter(date_prediction__gte=today, product__is_active=True)


# ── Catalogue et stock ───────────────────────────────────────────────
def count(u, user, today):
    return _result(['count'], [(Product.objects.filter(is_active=True).count(),)], link='/products')


def stock(u, user, today):
    status = Case(When(current_stock__lt=F('stock_threshold'), then=Value('below_threshold')), default=Value('ok'))
    rows, more = _take(_active_products(u).annotate(status=status).order_by('current_stock', 'name')
                       .values_list('name', 'current_stock', 'stock_threshold', 'status'))
    return _result(['product', 'stock', 'threshold', 'status'], rows, more, link=_product_link(u, '/stock'))


def rupture(u, user, today):
    empty = list(_active_products(u).filter(current_stock__lte=0).order_by('name')
                 .values_list('name', 'current_stock', 'stock_threshold')[:LIMIT])
    rows = [(name, current, limit, 'out_of_stock', None) for name, current, limit in empty]
    seen = {row[0] for row in rows}
    future = _future_predictions(today)
    predicted = future.filter(rupture=True)
    if 'product' in u.ids:
        predicted = predicted.filter(product_id=u.ids['product'])
    predicted = (predicted.values('product__name', 'product__current_stock', 'product__stock_threshold')
                 .annotate(first=Min('date_prediction')).order_by('product__name')[:LIMIT])
    rows += [(p['product__name'], p['product__current_stock'], p['product__stock_threshold'], 'predicted', p['first'])
             for p in predicted if p['product__name'] not in seen]
    rows.sort(key=lambda row: (row[3] != 'out_of_stock', row[4] or today, row[0]))
    return _result(['product', 'stock', 'threshold', 'status', 'rupture_date'], rows[:LIMIT], len(rows) > LIMIT,
                   link='/stock', summary={'forecast_available': future.exists()})


def threshold(u, user, today):
    gap = ExpressionWrapper(F('stock_threshold') - F('current_stock'), output_field=MONEY)
    rows, more = _take(_active_products(u).filter(current_stock__lt=F('stock_threshold')).annotate(gap=gap)
                       .order_by('-gap', 'name').values_list('name', 'current_stock', 'stock_threshold', 'gap'))
    return _result(['product', 'stock', 'threshold', 'gap'], rows, more, link='/stock')


def products(u, user, today):
    rows, more = _take(_active_products(u).order_by('name').values_list('name', 'category__name', 'current_stock', 'price'))
    return _result(['product', 'category', 'stock', 'price'], rows, more, link='/products',
                   no_data=not Product.objects.filter(is_active=True).exists())


def category(u, user, today):
    if 'product' in u.ids:
        rows = list(Product.objects.filter(pk=u.ids['product']).values_list('name', 'category__name'))
        return _result(['product', 'category'], rows, link=_product_link(u, '/products'))
    active = Q(product__is_active=True)
    rows, more = _take(Category.objects.filter(is_active=True)
                       .annotate(n=Count('product', filter=active), total=Sum('product__current_stock', filter=active))
                       .order_by('-n', 'name').values_list('name', 'n', 'total'))
    return _result(['category', 'product_count', 'total_stock'], rows, more, link='/products', no_data=True)


def supplier(u, user, today):
    if 'product' in u.ids and 'supplier' not in u.ids:
        rows = list(Product.objects.filter(pk=u.ids['product']).values_list('name', 'supplier__name', 'supplier__lead_time'))
        return _result(['product', 'supplier', 'lead_time'], rows, link=_product_link(u, '/suppliers'))
    suppliers = Supplier.objects.filter(is_active=True)
    if 'supplier' in u.ids:
        suppliers = suppliers.filter(pk=u.ids['supplier'])
    rows, more = _take(suppliers.annotate(n=Count('product', filter=Q(product__is_active=True)))
                       .order_by(F('lead_time').asc(nulls_last=True), 'name').values_list('name', 'lead_time', 'n'))
    return _result(['supplier', 'lead_time', 'products_supplied'], rows, more, link='/suppliers', no_data=True)


def stock_value(u, user, today):
    value = ExpressionWrapper(F('current_stock') * F('price'), output_field=MONEY)
    selected = _active_products(u)
    total = selected.filter(price__isnull=False).aggregate(total=Sum(value))['total'] or Decimal(0)
    summary = {'total': total, 'unpriced': selected.filter(Q(price__isnull=True) | Q(price=0)).count()}
    if u.ids:
        rows, more = _take(selected.annotate(value=value).order_by(F('value').desc(nulls_last=True), 'name')
                           .values_list('name', 'current_stock', 'price', 'value'))
        return _result(['product', 'stock', 'price', 'value'], rows, more, summary=summary, link=_product_link(u, '/stock'))
    rows, more = _take(selected.values('category__name').annotate(n=Count('id'), total=Sum(value))
                       .order_by(F('total').desc(nulls_last=True), 'category__name')
                       .values_list('category__name', 'n', 'total'))
    return _result(['category', 'product_count', 'value'], rows, more, summary=summary, link='/stock')


def _live_movements():
    """Mouvements ni annulés ni d'annulation."""
    return MouvementStock.objects.filter(annule__isnull=True, annulation__isnull=True)


def movements(u, user, today):
    moves = _live_movements().filter(produit__isnull=False)
    if 'product' in u.ids:
        moves = moves.filter(produit_id=u.ids['product'])
    if 'category' in u.ids:
        moves = moves.filter(produit__category_id=u.ids['category'])
    direction = u.entities.get('movement')
    if direction:
        moves = moves.filter(movement_type='IN' if direction == 'in' else 'OUT')
    code, period = _period(u, today)
    if period:
        moves = moves.filter(date__range=period)
    rows, more = _take(moves.order_by('-date', '-timestamp')
                       .values_list('date', 'produit__name', 'movement_type', 'quantity', 'reason'))
    return _result(['date', 'product', 'movement_type', 'quantity', 'reason'], rows, more,
                   summary={'period': code}, link='/buy-sell/mouvements', no_data=not MouvementStock.objects.exists())


def dormant(u, user, today):
    days = int(u.entities.get('n') or DORMANT_DEFAULT)
    recent = _live_movements().filter(produit=OuterRef('pk'), date__gte=today - timedelta(days=days))
    last = Max('mouvements_stock__date', filter=Q(mouvements_stock__annule__isnull=True,
                                                   mouvements_stock__annulation__isnull=True))
    rows, more = _take(_active_products(u).filter(~Exists(recent)).annotate(last=last)
                       .order_by(F('last').asc(nulls_first=True), 'name').values_list('name', 'current_stock', 'last'))
    return _result(['product', 'stock', 'last_movement'], rows, more, summary={'days': days}, link='/stock')


# ── Prévisions et alertes ────────────────────────────────────────────
def prediction(u, user, today):
    future = _future_predictions(today)
    selected = future
    code, period = _period(u, today)
    if period:
        selected = selected.filter(date_prediction__range=(max(period[0], today), period[1]))
    if 'product' in u.ids:
        selected = selected.filter(product_id=u.ids['product'])
    status = Case(When(rupture=True, then=Value('predicted')), default=Value('ok'))
    rows, more = _take(selected.annotate(status=status).order_by('date_prediction', 'stock_prevu', 'product__name')
                       .values_list('product__name', 'date_prediction', 'stock_prevu', 'status'))
    return _result(['product', 'date', 'forecast_stock', 'status'], rows, more, summary={'period': code},
                   link=_product_link(u, '/forecasting'), no_data=not future.exists())


RISK_COLUMNS = ['product', 'stock', 'lowest_forecast', 'rupture_date', 'verdict']


def shortage_risk(u, user, today):
    code, period = _period(u, today)
    start, end = (max(period[0], today), period[1]) if period else (today, today + timedelta(days=RISK_HORIZON))
    available = _future_predictions(today).exists()
    summary = {'period': code, 'start': start, 'end': end, 'forecast_available': available}
    per_product = (_future_predictions(today).filter(date_prediction__range=(start, end)).values('product_id')
                   .annotate(low=Min('stock_prevu'), first=Min('date_prediction', filter=Q(rupture=True))))
    if 'product' in u.ids:
        product = _active_products(u).values('pk', 'name', 'current_stock').first()
        if not product:
            return _result(RISK_COLUMNS, [], summary=summary)
        found = per_product.filter(product_id=product['pk']).order_by('product_id').first()
        if product['current_stock'] <= 0:
            verdict = 'out_now'
        elif not found:
            verdict = 'no_forecast'
        else:
            verdict = 'rupture_expected' if found['first'] else 'enough'
        summary['verdict'] = verdict
        row = (product['name'], product['current_stock'], found['low'] if found else None,
               found['first'] if found else None, verdict)
        return _result(RISK_COLUMNS, [row], summary=summary, link=_product_link(u, '/forecasting'))
    at_risk = per_product.filter(first__isnull=False)
    if 'category' in u.ids:
        at_risk = at_risk.filter(product__category_id=u.ids['category'])
    rows, more = _take(at_risk.order_by('first', 'product__name')
                       .values_list('product__name', 'product__current_stock', 'low', 'first'))
    return _result(RISK_COLUMNS, [(*row, 'rupture_expected') for row in rows], more, summary=summary,
                   link='/forecasting', no_data=not available)


def recommandation(u, user, today):
    selected = Recommandation.objects.filter(product__isnull=False)
    if 'product' in u.ids:
        selected = selected.filter(product_id=u.ids['product'])
    rank = Case(When(priority='HAUTE', then=1), When(priority='MOYENNE', then=2), default=3, output_field=IntegerField())
    status = Case(When(est_applique=True, then=Value('applied')), default=Value('pending'))
    rows, more = _take(selected.annotate(rank=rank, status=status)
                       .order_by('rank', F('date_prediction').asc(nulls_last=True), 'pk')
                       .values_list('product__name', 'type_recommandation', 'quantite_suggeree', 'priority',
                                    'date_prediction', 'status'))
    return _result(['product', 'type', 'suggested_qty', 'priority', 'date', 'status'], rows, more,
                   link='/forecasting', no_data=not Recommandation.objects.exists())


def alerts(u, user, today):
    active = visible_alerts(user).filter(est_resolu=False)
    if 'product' in u.ids:
        active = active.filter(produit_id=u.ids['product'])
    rank = Case(When(priorite='critique', then=1), When(priorite='haute', then=2), default=3, output_field=IntegerField())
    rows, more = _take(active.annotate(rank=rank).order_by('rank', '-creer_le')
                       .values_list('creer_le', 'produit__name', 'type_alert', 'priorite'))
    return _result(['created', 'product', 'alert_type', 'priority'], rows, more, link='/alerts')


# ── Documents (règles de lecture centrales) ──────────────────────────
def _line_amount():
    return ExpressionWrapper(F('quantite') * F('prix_unitaire') - F('remise_applique'), output_field=MONEY)


def _sales_in(user, period):
    """(ventes, lignes avec produit) visibles par l'utilisateur sur la période."""
    sales_qs, lines = access.visible_sales(user), access.visible_sale_lines(user)
    if period:
        sales_qs = sales_qs.filter(date_vente__date__range=period)
        lines = lines.filter(donnee_vente__date_vente__date__range=period)
    return sales_qs, lines.filter(produit__isnull=False)


def top_sales(u, user, today):
    """Ventes livrées par produit, limitées aux ventes que l'utilisateur peut lire."""
    code, period = _period(u, today)
    _, lines = _sales_in(user, period)
    lines = lines.filter(donnee_vente__status=DELIVERED)
    if 'category' in u.ids:
        lines = lines.filter(produit__category_id=u.ids['category'])
    ordering = ('quantity', 'produit_id') if u.entities.get('order') == 'asc' else ('-quantity', 'produit_id')
    size = min(max(int(u.entities.get('n') or TOP_DEFAULT), 1), LIMIT)
    found = (lines.values('produit_id', 'produit__name').annotate(quantity=Sum('quantite'), amount=Sum(_line_amount()))
             .order_by(*ordering)[:size])
    rows = [(r['produit__name'], r['quantity'], r['amount']) for r in found]
    return _result(['product', 'quantity_sold', 'line_amount'], rows, summary={'period': code}, link='/buy-sell/ventes',
                   no_data=not access.visible_sales(user).filter(status=DELIVERED).exists())


def _sales_totals(u, user, period):
    """(nombre de ventes, ou quantité si un produit est cité ; montant) des ventes livrées sur la période."""
    sales_qs, lines = _sales_in(user, period)
    if 'product' in u.ids:
        totals = (lines.filter(donnee_vente__status=DELIVERED, produit_id=u.ids['product'])
                  .aggregate(n=Sum('quantite'), amount=Sum(_line_amount())))
    else:
        totals = sales_qs.filter(status=DELIVERED).aggregate(n=Count('id'), amount=Sum('montant_total'))
    return totals['n'] or 0, totals['amount'] or Decimal(0)


def sales(u, user, today):
    code, period = _period(u, today, default='this_month')
    sales_qs, lines = _sales_in(user, period)
    if 'product' in u.ids:
        rows = list(lines.filter(produit_id=u.ids['product']).values('donnee_vente__status')
                    .annotate(n=Sum('quantite'), amount=Sum(_line_amount())).order_by('donnee_vente__status')
                    .values_list('donnee_vente__status', 'n', 'amount'))
        columns = ['status', 'quantity', 'line_amount']
    else:
        rows = list(sales_qs.values('status').annotate(n=Count('id'), amount=Sum('montant_total')).order_by('status')
                    .values_list('status', 'n', 'amount'))
        columns = ['status', 'sales_count', 'amount']
    delivered = next((row for row in rows if row[0] == DELIVERED), (DELIVERED, 0, Decimal(0)))
    summary = {'period': code, 'count': delivered[1] or 0, 'amount': delivered[2] or Decimal(0),
               'by_product': 'product' in u.ids}
    return _result(columns, rows, summary=summary, link='/buy-sell/ventes', no_data=not access.visible_sales(user).exists())


def compare(u, user, today):
    first = u.entities.get('period') or 'this_month'
    second = u.entities.get('period2') or ('last_month' if first == 'this_month' else None)
    rows = []
    for code in (first, second):
        period = bounds(code, today)
        if period:
            rows.append((code, *_sales_totals(u, user, period)))
    summary = {'by_product': 'product' in u.ids}
    if len(rows) == 2 and rows[1][2]:
        summary['change'] = (rows[0][2] - rows[1][2]) * 100 / rows[1][2]
    columns = ['period', 'quantity' if 'product' in u.ids else 'sales_count', 'amount']
    return _result(columns, rows, summary=summary, link='/buy-sell/analyse', no_data=not access.visible_sales(user).exists())


def purchases(u, user, today):
    code, period = _period(u, today)
    orders = access.visible_purchases(user).annotate(day=Coalesce('date_commande', 'creer_le'))
    if period:
        orders = orders.filter(day__date__range=period)
    if 'supplier' in u.ids:
        orders = orders.filter(fournisseur_id=u.ids['supplier'])
    if u.entities.get('state') == 'pending':
        orders = orders.filter(status='En attente')
    rows = list(orders.values('status').annotate(n=Count('id'), amount=Sum('montant_total')).order_by('status')
                .values_list('status', 'n', 'amount'))
    summary = {'period': code, 'count': sum(row[1] for row in rows),
               'amount': sum((row[2] or Decimal(0) for row in rows), Decimal(0))}
    return _result(['status', 'orders', 'amount'], rows, summary=summary, link='/buy-sell/achats',
                   no_data=not access.visible_purchases(user).exists())


def refunds(u, user, today):
    code, period = _period(u, today)
    visible = access.visible_refunds(user)
    selected = visible
    if period:
        selected = selected.filter(date_remboursement__date__range=period)
    if 'product' in u.ids:
        selected = selected.filter(produit_id=u.ids['product'])
    if u.entities.get('state') == 'unsettled':
        selected = selected.filter(statut_reglement='Non réglé')
    totals = selected.aggregate(n=Count('id'), amount=Sum('montant'),
                                unsettled=Sum('montant', filter=Q(statut_reglement='Non réglé')))
    rows, more = _take(selected.order_by('-date_remboursement', '-pk')
                       .values_list('date_remboursement', 'source_type', 'produit__name', 'quantite', 'montant',
                                    'statut_reglement'))
    summary = {'period': code, 'count': totals['n'], 'amount': totals['amount'] or Decimal(0),
               'unsettled': totals['unsettled'] or Decimal(0)}
    return _result(['date', 'refund_type', 'product', 'quantity', 'amount', 'settlement'], rows, more,
                   summary=summary, link='/buy-sell/retours', no_data=not visible.exists())


def supplier_perf(u, user, today):
    suppliers = Supplier.objects.filter(is_active=True)
    orders = access.visible_purchases(user).filter(fournisseur__isnull=False)
    if 'supplier' in u.ids:
        suppliers = suppliers.filter(pk=u.ids['supplier'])
        orders = orders.filter(fournisseur_id=u.ids['supplier'])
    code, period = _period(u, today)
    if period:
        orders = orders.annotate(day=Coalesce('date_commande', 'creer_le')).filter(day__date__range=period)
    volumes = {row['fournisseur_id']: row for row in
               orders.values('fournisseur_id').annotate(n=Count('id'), amount=Sum('montant_total'))}
    delays = {}
    delivered = (orders.filter(status=DELIVERED, date_commande__isnull=False, livraison_actuelle__isnull=False)
                 .values_list('fournisseur_id', 'date_commande', 'livraison_actuelle')[:DELAY_SAMPLE])
    for supplier_id, ordered, received in delivered:
        delays.setdefault(supplier_id, []).append((received - ordered).total_seconds() / 86400)
    rows = []
    for pk, name, lead_time in suppliers.values_list('pk', 'name', 'lead_time'):
        volume, measured = volumes.get(pk, {}), delays.get(pk)
        rows.append((name, lead_time, volume.get('n', 0), volume.get('amount') or Decimal(0),
                     round(sum(measured) / len(measured), 1) if measured else None))
    if any(word in u.text for word in ('delai', 'vite', 'rapide', 'fastest')):
        never = 10 ** 6
        rows.sort(key=lambda row: (row[4] if row[4] is not None else row[1] if row[1] is not None else never, row[0]))
    else:
        rows.sort(key=lambda row: (-row[3], row[0]))
    return _result(['supplier', 'lead_time', 'orders', 'amount', 'measured_delay'], rows[:LIMIT], len(rows) > LIMIT,
                   summary={'period': code}, link='/suppliers', no_data=True)


QUERIES = {
    'COUNT': count, 'STOCK': stock, 'RUPTURE': rupture, 'THRESHOLD': threshold, 'PRODUCTS': products,
    'CATEGORY': category, 'SUPPLIER': supplier, 'PREDICTION': prediction, 'TOP_SALES': top_sales,
    'RECOMMANDATION': recommandation, 'STOCK_VALUE': stock_value, 'MOVEMENTS': movements, 'DORMANT': dormant,
    'COMPARE': compare, 'SALES': sales, 'PURCHASES': purchases, 'ALERTS': alerts, 'REFUNDS': refunds,
    'SUPPLIER_PERF': supplier_perf, 'SHORTAGE_RISK': shortage_risk,
}


def run(u, user, today=None):
    """`Result` pour l'intention comprise, ou None si elle n'a pas de requête (HELP)."""
    query = QUERIES.get(u.intent)
    return query(u, user, today or timezone.localdate()) if query else None
