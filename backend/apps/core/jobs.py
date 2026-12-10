"""Durable task state; callbacks execute outside database transactions.

`core` ne connaît aucune application métier : chaque application déclare ses types de
traitement dans `AppConfig.ready()` avec `register_job_kind`. Les chemins sont résolus à
l'exécution (et non à l'enregistrement), ce qui permet de les remplacer dans les tests.
"""
from importlib import import_module
from django.db import transaction
from django.utils import timezone
from django_q.tasks import async_task
from .models import BackgroundJob

_JOB_KINDS = {}


def register_job_kind(kind, run, confirm=None):
    """Déclare un type de traitement : `run(params, user_id)` et, en option, `confirm(job, items, user)`."""
    _JOB_KINDS[kind] = {'run': run, 'confirm': confirm}


def registered_job_kinds():
    return frozenset(_JOB_KINDS)


def _resolve(path):
    module, name = path.rsplit('.', 1)
    return getattr(import_module(module), name)


def job_confirmer(kind):
    """Fonction de confirmation du type de traitement, ou None s'il n'en a pas."""
    path = _JOB_KINDS.get(kind, {}).get('confirm')
    return _resolve(path) if path else None


def dispatch(job_id):
    try:
        async_task('apps.core.jobs.execute_job', str(job_id))
    except Exception:
        BackgroundJob.objects.filter(pk=job_id).update(status='FAILED', error='Le traitement ne peut pas être mis en file.', finished_at=timezone.now())


@transaction.atomic
def create_job(kind, owner, params):
    if kind not in _JOB_KINDS:
        raise ValueError('Type de traitement inconnu.')
    job = BackgroundJob.objects.create(kind=kind, owner=owner, params=params)
    transaction.on_commit(lambda: dispatch(job.pk))
    return job


def execute_job(job_id):
    if not BackgroundJob.objects.filter(pk=job_id, status='QUEUED').update(status='RUNNING', started_at=timezone.now(), progress=5):
        return
    job = BackgroundJob.objects.get(pk=job_id)
    attempt = {'pk': job_id, 'status': 'RUNNING', 'started_at': job.started_at}
    try:
        if job.kind not in _JOB_KINDS:
            raise ValueError('Type de traitement inconnu.')
        result = _resolve(_JOB_KINDS[job.kind]['run'])(job.params, job.owner_id)
        status = result.get('status', 'DONE')
        if status not in {'DONE', 'NEEDS_REVIEW', 'PARTIAL', 'FAILED'}:
            raise ValueError('État de résultat invalide.')
        BackgroundJob.objects.filter(**attempt).update(status=status, result=result, progress=100, finished_at=timezone.now())
    except Exception as error:
        BackgroundJob.objects.filter(**attempt).update(status='FAILED', error=str(error), finished_at=timezone.now())
