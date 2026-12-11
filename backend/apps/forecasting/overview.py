"""Vue d'ensemble de la fiabilité des prévisions (page « Modèles IA »).

Lecture seule : rien n'est écrit et le moteur de prévision n'est pas modifié. L'erreur relative (WAPE) est
reconstituée à partir de ce que le moteur enregistre déjà (`Modele.mae`, `periode_evaluation`,
`evaluation_start/end`) et des ventes de la même fenêtre relues dans `MouvementStock` avec les mêmes
filtres que `engine.daily_history` (sorties, hors annulations) :

    WAPE = somme des erreurs absolues / somme des ventes  (erreurs absolues = MAE × jours évalués)

Le verdict compare aussi à une prévision naïve (« même jour de la semaine précédente »).
Limite connue : le moteur choisit l'algorithme de chaque produit sur la fenêtre même qui est évaluée ici,
l'erreur du « choisi » est donc légèrement optimiste.
"""
from collections import defaultdict
from datetime import timedelta

from django.db.models import Count, Sum

from apps.catalogue.models import Product
from apps.stock.models import MouvementStock

from .models import ForecastRun, Modele, Prediction

# Conventions de départ (synthèse de repères sectoriels : voir docs/rapport-page-modeles-2026-12-12.md).
# Ce sont des conventions, pas des normes : les ajuster ici, à un seul endroit.
RELIABLE_MAX_WAPE = 0.30
WATCH_MAX_WAPE = 0.50
MIN_WINDOW_SALES = 20          # en dessous, sur la fenêtre évaluée, le verdict n'est qu'indicatif
NAIVE_LAG_DAYS = 7
MAX_LISTED_FAILURES = 20

LEVELS = ('reliable', 'watch', 'unreliable', 'indicative', 'unavailable')


def compute_wape(absolute_error, sales):
    return absolute_error / sales if sales > 0 else None


def reliability_level(wape, naive_wape, window_sales):
    """Retourne `(niveau, raison)`. Pur, sans accès à la base."""
    if wape is None:
        return 'unavailable', 'no_sales'
    if window_sales < MIN_WINDOW_SALES:
        return 'indicative', 'low_volume'
    if naive_wape is not None and wape >= naive_wape:
        return 'unreliable', 'not_better_than_naive'
    if wape <= RELIABLE_MAX_WAPE:
        return 'reliable', 'within_threshold'
    if wape <= WATCH_MAX_WAPE:
        return 'watch', 'within_threshold'
    return 'unreliable', 'above_threshold'


def failure_code(message):
    text = str(message or '').lower()
    if 'aucun historique' in text:
        return 'no_history'
    if 'insuffisant' in text:
        return 'insufficient_history'
    return 'other'


def _sales_by_product_day(product_ids, first_day, last_day):
    sales = defaultdict(dict)
    rows = MouvementStock.objects.filter(
        produit_id__in=product_ids, date__gte=first_day, date__lte=last_day, movement_type='OUT',
        annule__isnull=True, annulation__isnull=True,
    ).values('produit_id', 'date').annotate(total=Sum('quantity'))
    for row in rows:
        sales[row['produit_id']][row['date']] = float(row['total'])
    return sales


def _window_days(start, end):
    return [start + timedelta(days=offset) for offset in range((end - start).days + 1)]


def _window_stats(per_day, start, end):
    """Ventes de la fenêtre et erreur absolue d'une prévision naïve (même jour la semaine précédente)."""
    days = _window_days(start, end)
    sales = sum(per_day.get(day, 0.0) for day in days)
    naive_error = sum(abs(per_day.get(day, 0.0) - per_day.get(day - timedelta(days=NAIVE_LAG_DAYS), 0.0)) for day in days)
    return sales, naive_error


def latest_run():
    return ForecastRun.objects.filter(status__in=['DONE', 'PARTIAL']).order_by('-created_at').first()


def _run_payload(run, rows):
    starts = [row['evaluation_start'] for row in rows if row['evaluation_start']]
    ends = [row['evaluation_end'] for row in rows if row['evaluation_end']]
    errors = run.errors if isinstance(run.errors, list) else []
    names = dict(Product.objects.filter(pk__in=[e.get('product_id') for e in errors[:MAX_LISTED_FAILURES]])
                 .values_list('pk', 'name'))
    return {
        'id': str(run.pk), 'status': run.status,
        'created_at': run.created_at.isoformat(),
        'completed_at': run.completed_at.isoformat() if run.completed_at else None,
        'duration_seconds': (run.completed_at - run.created_at).total_seconds() if run.completed_at else None,
        'horizon': run.horizon,
        'evaluation_start': min(starts).isoformat() if starts else None,
        'evaluation_end': max(ends).isoformat() if ends else None,
        'evaluation_days': rows[0]['periode_evaluation'] if rows else None,
        'products_total': Product.objects.filter(is_active=True).count(),
        'products_evaluated': run.product_count,
        'products_failed': len(errors),
        'failures': [{'product_id': e.get('product_id'), 'name': names.get(e.get('product_id'), ''),
                      'reason': failure_code(e.get('error'))} for e in errors[:MAX_LISTED_FAILURES]],
        'failures_truncated': len(errors) > MAX_LISTED_FAILURES,
    }


def build_overview():
    attempt = ForecastRun.objects.order_by('-created_at').first()
    last_attempt = None if attempt is None else {
        'status': attempt.status, 'created_at': attempt.created_at.isoformat(),
        'completed_at': attempt.completed_at.isoformat() if attempt.completed_at else None,
    }
    run = latest_run()
    if run is None:
        return {'run': None, 'last_attempt': last_attempt, 'reliability': None, 'algorithms': [],
                'thresholds': _thresholds()}

    rows = list(Modele.objects.filter(run=run).values(
        'nom_modele', 'product_id', 'mae', 'rmse', 'mape', 'score', 'periode_evaluation', 'evaluation_start', 'evaluation_end'))
    dated = [row for row in rows if row['evaluation_start'] and row['evaluation_end'] and row['product_id']]
    sales = {}
    if dated:
        first = min(row['evaluation_start'] for row in dated) - timedelta(days=NAIVE_LAG_DAYS)
        last = max(row['evaluation_end'] for row in dated)
        sales = _sales_by_product_day({row['product_id'] for row in dated}, first, last)

    # Ventes, erreur naïve et erreur absolue de chaque (produit, algorithme).
    by_algorithm = defaultdict(list)
    for row in rows:
        by_algorithm[row['nom_modele']].append(row)
    window = {}
    for row in dated:
        key = (row['product_id'], row['evaluation_start'], row['evaluation_end'])
        if key not in window:
            window[key] = _window_stats(sales.get(row['product_id'], {}), row['evaluation_start'], row['evaluation_end'])
    chosen_by_product = dict(Prediction.objects.filter(run=run).values_list('product_id', 'modele_utilise').distinct())
    chosen_count = {name: count for name, count in Prediction.objects.filter(run=run).values('modele_utilise')
                    .annotate(n=Count('product', distinct=True)).values_list('modele_utilise', 'n')}

    algorithms = []
    for name, items in by_algorithm.items():
        error = total_sales = 0.0
        measured = 0
        for row in items:
            key = (row['product_id'], row['evaluation_start'], row['evaluation_end'])
            if key in window:
                error += row['mae'] * row['periode_evaluation']
                total_sales += window[key][0]
                measured += 1
        count = len(items)
        algorithms.append({
            'name': name, 'products': count, 'chosen_count': chosen_count.get(name, 0),
            'wape': compute_wape(error, total_sales) if measured else None,
            'mae': sum(r['mae'] for r in items) / count, 'rmse': sum(r['rmse'] for r in items) / count,
            'mape': sum(r['mape'] for r in items) / count, 'score': sum(r['score'] for r in items) / count,
        })
    algorithms.sort(key=lambda item: (item['wape'] is None, item['wape'] if item['wape'] is not None else 0, item['name']))
    best = next((item['wape'] for item in algorithms if item['wape'] is not None), None)
    for item in algorithms:
        item['is_best'] = best is not None and item['wape'] is not None and round(item['wape'], 6) == round(best, 6)

    # Erreur de ce qui est réellement utilisé : l'algorithme retenu pour chaque produit.
    best_row = {row['product_id']: row for row in dated if row['nom_modele'] == chosen_by_product.get(row['product_id'])}
    for row in dated:  # sans prévision enregistrée pour ce produit : repli sur le meilleur score, comme le moteur
        current = best_row.get(row['product_id'])
        if row['product_id'] not in chosen_by_product and (current is None or row['score'] > current['score']):
            best_row[row['product_id']] = row
    error = naive = total_sales = days = 0.0
    for product_id, row in best_row.items():
        sales_total, naive_error = window[(product_id, row['evaluation_start'], row['evaluation_end'])]
        error += row['mae'] * row['periode_evaluation']
        naive += naive_error
        total_sales += sales_total
        days += row['periode_evaluation']
    wape = compute_wape(error, total_sales)
    naive_wape = compute_wape(naive, total_sales)
    level, reason = reliability_level(wape, naive_wape, total_sales)
    reliability = {
        'level': level, 'reason': reason, 'wape': wape, 'naive_wape': naive_wape,
        'window_sales': total_sales, 'error_per_product_day': (error / days) if days else None,
        'products_measured': len(best_row),
    }
    return {'run': _run_payload(run, rows), 'last_attempt': last_attempt, 'reliability': reliability,
            'algorithms': algorithms, 'thresholds': _thresholds()}


def _thresholds():
    return {'reliable_max': RELIABLE_MAX_WAPE, 'watch_max': WATCH_MAX_WAPE, 'min_sales': MIN_WINDOW_SALES}
