"""Suivi de la consommation : agrégats par jour, fournisseur, modèle et fonction.

Compté localement (ce que PrediStock a envoyé), jamais le solde ni le quota chez le fournisseur. Aucun contenu de
prompt ou de réponse n'est conservé. Les agrégats de plus de 12 mois sont purgés. Enregistrer ne doit jamais faire
échouer l'appel qui est mesuré.
"""
import datetime
import logging

from django.core.cache import cache
from django.db import DatabaseError, transaction
from django.db.models import F, Max, Sum
from django.utils import timezone

from .models import LLMUsage

logger = logging.getLogger(__name__)
RETENTION_DAYS = 366


def record_usage(feature, provider, model, *, input_tokens=0, output_tokens=0, error=False, latency_ms=0):
    today = timezone.localdate()
    try:
        with transaction.atomic():
            row, _ = LLMUsage.objects.get_or_create(day=today, provider=provider, model=model, feature=feature)
            LLMUsage.objects.filter(pk=row.pk).update(
                requests=F('requests') + 1, errors=F('errors') + (1 if error else 0),
                input_tokens=F('input_tokens') + max(0, int(input_tokens)),
                output_tokens=F('output_tokens') + max(0, int(output_tokens)),
                latency_ms_total=F('latency_ms_total') + max(0, int(latency_ms)), last_used_at=timezone.now())
    except DatabaseError:
        logger.warning('Consommation IA non enregistrée (erreur de base de données).')
        return
    if cache.add(f'llm:usage:purged:{today.isoformat()}', 1, 24 * 3600):
        purge_old_usage(today)


def purge_old_usage(today=None):
    today = today or timezone.localdate()
    return LLMUsage.objects.filter(day__lt=today - datetime.timedelta(days=RETENTION_DAYS)).delete()[0]


def _totals(queryset):
    data = queryset.aggregate(requests=Sum('requests'), errors=Sum('errors'), input_tokens=Sum('input_tokens'),
                              output_tokens=Sum('output_tokens'), latency=Sum('latency_ms_total'),
                              last_used_at=Max('last_used_at'))
    requests_count = data['requests'] or 0
    return {
        'requests': requests_count, 'errors': data['errors'] or 0,
        'input_tokens': data['input_tokens'] or 0, 'output_tokens': data['output_tokens'] or 0,
        'avg_latency_ms': round((data['latency'] or 0) / requests_count) if requests_count else None,
        'last_used_at': data['last_used_at'].isoformat() if data['last_used_at'] else None,
    }


def usage_summary(days):
    """Totaux, détail par modèle et par fonction, et évolution par jour sur les `days` derniers jours."""
    since = timezone.localdate() - datetime.timedelta(days=days - 1)
    rows = LLMUsage.objects.filter(day__gte=since)
    by_model = [{'provider': provider, 'model': model, **_totals(rows.filter(provider=provider, model=model))}
                for provider, model in rows.values_list('provider', 'model').distinct().order_by('provider', 'model')]
    by_feature = [{'feature': feature, **_totals(rows.filter(feature=feature))}
                  for feature in rows.values_list('feature', flat=True).distinct().order_by('feature')]
    by_day = [{'day': day.isoformat(), 'requests': requests_count, 'tokens': (tokens_in or 0) + (tokens_out or 0)}
              for day, requests_count, tokens_in, tokens_out in
              rows.values_list('day').annotate(Sum('requests'), Sum('input_tokens'), Sum('output_tokens')).order_by('day')]
    by_model.sort(key=lambda item: item['input_tokens'] + item['output_tokens'], reverse=True)
    return {'period_days': days, 'totals': _totals(rows), 'by_model': by_model, 'by_feature': by_feature,
            'by_day': by_day, 'measured_by': 'predistock'}
