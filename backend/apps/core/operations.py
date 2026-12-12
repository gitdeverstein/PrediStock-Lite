from django.db import transaction
from rest_framework import viewsets, serializers
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView
from rest_framework.exceptions import ValidationError
from .models import BackgroundJob, BackupRun, SystemSettings
from .utils import StandardResponse
from .jobs import dispatch, job_confirmer
from .permissions import is_administrator
from .throttling import ProcessingThrottle
from . import backup


class JobSerializer(serializers.ModelSerializer):
    class Meta:
        model = BackgroundJob
        fields = ['id', 'kind', 'status', 'result', 'error', 'progress', 'created_at', 'started_at', 'finished_at']


class JobViewSet(viewsets.ReadOnlyModelViewSet):
    permission_classes = [IsAuthenticated]
    serializer_class = JobSerializer

    def get_throttles(self):
        if getattr(self, 'action', None) == 'retry':
            from apps.core.throttling import ProcessingThrottle
            return [ProcessingThrottle()]
        return super().get_throttles()

    def get_queryset(self):
        from datetime import timedelta
        from django.utils import timezone
        # Lit avant d'écrire : un import en cours bloque toute écriture, et cette liste est interrogée en continu.
        lost = BackgroundJob.objects.filter(owner=self.request.user, status='RUNNING',
                                            started_at__lt=timezone.now() - timedelta(seconds=960))
        if lost.exists():
            lost.update(status='FAILED', error='Le traitement a dépassé sa durée maximale. Vous pouvez le relancer.',
                        finished_at=timezone.now())
        return BackgroundJob.objects.filter(owner=self.request.user).order_by('-created_at')

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def confirm(self, request, pk=None):
        job = self.get_object()
        confirm = job_confirmer(job.kind)
        if confirm is None or not isinstance(request.data.get('items'), list):
            raise ValidationError('Liste de lignes OCR requise.')
        return StandardResponse.render(data=confirm(job, request.data['items'], request.user))

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def retry(self, request, pk=None):
        job = self.get_queryset().select_for_update().get(pk=self.get_object().pk)
        if job.status not in ['FAILED', 'PARTIAL']:
            raise ValidationError('Seul un traitement échoué ou partiel peut être relancé.')
        job.status = 'QUEUED'; job.error = ''; job.progress = 0; job.started_at = None; job.finished_at = None
        job.save(update_fields=['status', 'error', 'progress', 'started_at', 'finished_at'])
        transaction.on_commit(lambda: dispatch(job.pk))
        return StandardResponse.render(data={'job_id': str(job.pk)}, status_code=202)


class SettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = SystemSettings
        fields = ['company_name', 'system_name']


class SystemSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        settings, _ = SystemSettings.objects.get_or_create(pk=1)
        return StandardResponse.render(data=SettingsSerializer(settings).data)

    def patch(self, request):
        from rest_framework.exceptions import PermissionDenied
        if not is_administrator(request.user):
            raise PermissionDenied('Modification réservée aux administrateurs.')
        settings, _ = SystemSettings.objects.get_or_create(pk=1)
        serializer = SettingsSerializer(settings, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True); serializer.save()
        return StandardResponse.render(data=serializer.data)


def _require_admin(request):
    from rest_framework.exceptions import PermissionDenied
    if not is_administrator(request.user):
        raise PermissionDenied('Réservé aux administrateurs.')


def _run_payload(run):
    if run is None:
        return None
    return {'status': run.status, 'trigger': run.trigger, 'finished_at': run.finished_at,
            'file_name': run.file_name, 'size_bytes': run.size_bytes, 'error': run.error}


class BackupStatusView(APIView):
    """État des sauvegardes hors du PC, pour l'écran Paramètres de l'administrateur."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _require_admin(request)
        from django.conf import settings
        folder = backup.destination()
        last_success = BackupRun.objects.filter(status=BackupRun.Status.CREATED).first()
        return StandardResponse.render(data={
            'configured': folder is not None,
            'destination': str(folder) if folder else None,
            # cloud : OneDrive détecté ; custom : PREDISTOCK_BACKUP_DIR ; local : copie sur ce PC seulement ; off : coupé.
            'destination_kind': settings.BACKUP_DIR_KIND if folder else 'off',
            'interval_minutes': settings.BACKUP_INTERVAL_MINUTES,
            'keep_days': settings.BACKUP_KEEP_DAYS,
            'scheduled': backup.scheduler_running(),
            'last_success': _run_payload(last_success),
            'last_run': _run_payload(BackupRun.objects.first()),
        })


class BackupRunView(APIView):
    """Sauvegarde immédiate demandée par un administrateur (toujours écrite, même sans changement)."""
    permission_classes = [IsAuthenticated]
    throttle_classes = [ProcessingThrottle]

    def post(self, request):
        _require_admin(request)
        if backup.destination() is None:
            raise ValidationError('Sauvegardes désactivées (PREDISTOCK_BACKUP_DIR=off dans backend/.env).')
        result = backup.create_backup(trigger=BackupRun.Trigger.MANUAL)
        if result.status == BackupRun.Status.FAILED:
            return StandardResponse.render(message=result.error, status_code=500)
        return StandardResponse.render(data=_run_payload(BackupRun.objects.first()), message='Sauvegarde créée.')
