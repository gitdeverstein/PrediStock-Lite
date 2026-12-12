"""API d'import complet (`/api/core/data-import/`), réservée aux administrateurs.

`preview/` reçoit et vérifie le classeur sans rien écrire en base, `execute/` met l'import en file, `status/`
suit son avancement. Les erreurs portent un `code` stable (traduit par l'interface).
"""
import csv
from datetime import datetime, timedelta, timezone as dt_timezone

from django.db import transaction
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import serializers
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

from apps.core import backup
from apps.core.filenames import report_filename, user_day
from apps.core.jobs import create_job
from apps.core.models import BackgroundJob
from apps.core.permissions import IsAdministrator
from apps.core.throttling import DataImportThrottle
from apps.core.utils import StandardResponse

from . import staging
from .jobs import KIND, MAX_ISSUES, replace_enabled
from .reading import MAX_FILE_BYTES
from .service import APPEND, MODES, REPLACE, analyze, audit, is_locked

CONFIRMATION = 'EFFACER'
MAX_PREVIEW_SKIPPED = 100
ACTIVE = ('QUEUED', 'RUNNING')
#: Au-delà de ces délais, un traitement actif est considéré comme perdu.
RUNNING_LIMIT = timedelta(seconds=960)
QUEUED_LIMIT = timedelta(minutes=30)
#: Attente à partir de laquelle on signale qu'aucun processus de traitement ne répond.
WAITING_AFTER = timedelta(seconds=15)

ERRORS = {
    'missing_file': (400, 'Aucun fichier reçu.'),
    'file_too_large': (400, f'Le fichier dépasse {MAX_FILE_BYTES // (1024 * 1024)} Mo.'),
    'invalid_workbook': (400, 'Importation impossible. Aucune donnée n’a été modifiée.'),
    'token_expired': (400, 'La prévisualisation a expiré : choisissez de nouveau le fichier.'),
    'confirmation_required': (400, f'Saisissez {CONFIRMATION} pour confirmer le remplacement.'),
    'replace_disabled': (403, 'Le remplacement des données est désactivé sur ce serveur.'),
    'backup_disabled': (409, 'Les sauvegardes sont désactivées : le remplacement des données est refusé.'),
    'import_running': (409, 'Un import est déjà en cours.'),
    'not_found': (404, 'Import introuvable.'),
}


def _error(code, **data):
    status, message = ERRORS[code]
    return StandardResponse.render(data={'code': code, **data}, message=message, status_code=status)


class AdminView(APIView):
    permission_classes = [IsAuthenticated, IsAdministrator]


def _close_lost_jobs():
    """Lit d'abord : une écriture attendrait la fin de l'import en cours."""
    now = timezone.now()
    jobs = BackgroundJob.objects.filter(kind=KIND)
    for queryset, message in (
            (jobs.filter(status='RUNNING', started_at__lt=now - RUNNING_LIMIT),
             'L’import a été interrompu. Vos données précédentes sont intactes.'),
            (jobs.filter(status='QUEUED', created_at__lt=now - QUEUED_LIMIT),
             'L’import n’a jamais démarré : le processus de traitement (qcluster) ne répond pas.')):
        if queryset.exists():
            queryset.update(status='FAILED', error=message, finished_at=now)


def _active_job():
    _close_lost_jobs()
    return BackgroundJob.objects.filter(kind=KIND, status__in=ACTIVE).order_by('-created_at').first()


def _replace_block():
    if not replace_enabled():
        return 'replace_disabled'
    return 'backup_disabled' if backup.destination() is None else None


class PreviewView(AdminView):
    parser_classes = [MultiPartParser]
    throttle_classes = [DataImportThrottle]

    def post(self, request):
        upload = request.FILES.get('file')
        if upload is None:
            return _error('missing_file')
        if upload.size > MAX_FILE_BYTES:
            return _error('file_too_large')
        staging.purge(keep={job.params.get('token') for job in BackgroundJob.objects.filter(
            kind=KIND, status__in=ACTIVE)})
        token = staging.new_token()
        path = staging.workbook_path(token)
        with path.open('wb') as target:
            for chunk in upload.chunks():
                target.write(chunk)
        try:
            analysis = analyze(path)
        except Exception:
            staging.discard(token)
            raise
        if analysis.issues:
            staging.discard(token)
            audit.info('apercu_refuse utilisateur=%s erreurs=%s', request.user.pk, len(analysis.issues))
            return _error('invalid_workbook', total=len(analysis.issues),
                          issues=[issue.as_dict() for issue in analysis.issues[:MAX_ISSUES]])
        expires = staging.save_token(token, request.user.pk)
        replace, append = analysis.plans[REPLACE], analysis.plans[APPEND]
        audit.info('apercu utilisateur=%s', request.user.pk)
        blocked = _replace_block()
        return StandardResponse.render(data={
            'token': token,
            'expires_at': datetime.fromtimestamp(expires, dt_timezone.utc).isoformat(),
            'replace': {'allowed': blocked is None, 'blocked_code': blocked,
                        'erased': analysis.erased, 'added': replace.counts()},
            'append': {'allowed': not append.issues, 'added': append.counts(),
                       'skipped_count': len(append.skipped), 'skipped': append.skipped[:MAX_PREVIEW_SKIPPED],
                       'issues': [issue.as_dict() for issue in append.issues[:MAX_ISSUES]]},
        })


class ExecuteSerializer(serializers.Serializer):
    token = serializers.UUIDField()
    mode = serializers.ChoiceField(choices=MODES)
    confirmation = serializers.CharField(required=False, allow_blank=True, max_length=20, default='')


class ExecuteView(AdminView):
    throttle_classes = [DataImportThrottle]

    def post(self, request):
        serializer = ExecuteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        token, mode = serializer.validated_data['token'].hex, serializer.validated_data['mode']
        refusal = self._refusal(request, token, mode, serializer.validated_data['confirmation'])
        if refusal:
            audit.info('import_refuse utilisateur=%s mode=%s code=%s', request.user.pk, mode, refusal)
            return _error(refusal)
        with transaction.atomic():  # deux demandes simultanées : la seconde voit le traitement de la première
            if _active_job():
                return _error('import_running')
            job = create_job(KIND, request.user, {'token': token, 'mode': mode})
        audit.info('import_demande utilisateur=%s mode=%s traitement=%s', request.user.pk, mode, job.pk)
        return StandardResponse.render(data={'job_id': str(job.pk)}, status_code=202)

    def _refusal(self, request, token, mode, confirmation):
        if mode == REPLACE:
            blocked = _replace_block()
            if blocked:
                return blocked
            if confirmation != CONFIRMATION:
                return 'confirmation_required'
        # Contrôlé hors transaction : pendant un import, ouvrir une écriture attendrait puis échouerait.
        if is_locked() or _active_job():
            return 'import_running'
        return None if staging.token_is_valid(token, request.user.pk) else 'token_expired'


def _job_state(job):
    progress = staging.read_progress(job.params.get('token', '')) or {}
    done = job.status not in ACTIVE
    result = {key: value for key, value in job.result.items() if key not in ('skipped', 'status')}
    return {
        'job_id': str(job.pk),
        'mode': job.params.get('mode'),
        'status': job.status,
        'step': None if done else progress.get('step'),
        'percent': 100 if job.status == 'DONE' else progress.get('percent', 0),
        'waiting_worker': job.status == 'QUEUED' and timezone.now() - job.created_at > WAITING_AFTER,
        'message': job.error or result.pop('message', ''),
        'result': result if done else {},
    }


class StatusView(AdminView):
    """Sans identifiant : l'import en attente ou en cours (pour retrouver son état après un rechargement)."""

    def get(self, request, job_id=None):
        if job_id is None:
            job = _active_job()
            return StandardResponse.render(data={'job': _job_state(job) if job else None})
        _close_lost_jobs()
        job = BackgroundJob.objects.filter(pk=job_id, kind=KIND).first()
        return StandardResponse.render(data=_job_state(job)) if job else _error('not_found')


def _safe_cell(value):
    """Un tableur ne doit pas exécuter une valeur venue du fichier."""
    text = str(value)
    return f"'{text}" if text[:1] in ('=', '+', '-', '@', '\t', '\r') else text


class SkippedView(AdminView):
    """Liste complète des éléments ignorés, en CSV."""

    def get(self, request, job_id):
        job = BackgroundJob.objects.filter(pk=job_id, kind=KIND, status='DONE').first()
        if job is None:
            return _error('not_found')
        response = HttpResponse(content_type='text/csv; charset=utf-8')
        filename = report_filename(
            request.query_params.get('titre') or 'Éléments ignorés', 'csv',
            user_day(request.query_params.get('date')))
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        response.write('﻿')  # Excel reconnaît alors l'UTF-8
        writer = csv.writer(response, delimiter=';')
        writer.writerow(['feuille', 'ligne', 'identifiant', 'raison'])
        for item in job.result.get('skipped', []):
            writer.writerow([item['sheet'], item['row'], _safe_cell(item['key']), item['reason']])
        return response
