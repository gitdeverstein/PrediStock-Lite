import mimetypes, os
from django.http import FileResponse
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import viewsets, serializers
from rest_framework.viewsets import ModelViewSet
from rest_framework.decorators import action
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from apps.core.utils import StandardResponse
from apps.accounts.permissions import is_administrator
from rest_framework.exceptions import PermissionDenied
from django.db import transaction
import logging

logger = logging.getLogger(__name__)
from apps.core.throttling import ProcessingThrottle
from .filters import ExecutionPipelineFilter, PredictionFilter, RecommandationFilter
from .models import DataImport, ExecutionPipeline, Prediction, Recommandation
from .serializers import DataImportSerializer, ExecutionPipelineSerializer, PredictionSerializer, RecommandationSerializer, validate_support_file

class DataImportViewSet(ModelViewSet):
    queryset = DataImport.objects.all()
    serializer_class = DataImportSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ['get', 'post', 'delete']

    def get_throttles(self):
        return [ProcessingThrottle()] if self.request.method == 'POST' else []

    def get_queryset(self):
        qs = super().get_queryset()
        return qs if is_administrator(self.request.user) else qs.filter(uploaded_by=self.request.user)

    def perform_create(self, serializer):
        serializer.save(uploaded_by=self.request.user)

    @action(detail=True, methods=['get'])
    def download(self, request, pk=None):
        item = self.get_object()
        if not item.file_uploaded:
            from rest_framework.exceptions import NotFound
            raise NotFound('Fichier indisponible.')
        try:
            return FileResponse(item.file_uploaded.open('rb'), as_attachment=True, filename=os.path.basename(item.file_uploaded.name), content_type='application/octet-stream')
        except FileNotFoundError as exc:
            from rest_framework.exceptions import NotFound
            raise NotFound('Fichier indisponible.') from exc


class ExecutionPipelineViewSet(ModelViewSet):
    queryset = ExecutionPipeline.objects.all()
    serializer_class = ExecutionPipelineSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend]
    filterset_class = ExecutionPipelineFilter


class PredictionViewSet(ModelViewSet):
    queryset = Prediction.objects.all()
    serializer_class = PredictionSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend]
    filterset_class = PredictionFilter

    @action(detail=False, methods=['delete'])
    def bulk_delete(self, request):
        if not is_administrator(request.user):
            raise PermissionDenied('Suppression réservée aux administrateurs.')
        class Selection(serializers.Serializer):
            ids = serializers.ListField(child=serializers.IntegerField(min_value=1), allow_empty=False, max_length=1000)
        selection = Selection(data=request.data)
        selection.is_valid(raise_exception=True)
        ids = set(selection.validated_data['ids'])
        with transaction.atomic():
            qs = self.get_queryset().select_for_update().filter(pk__in=ids)
            count = qs.count()
            if count != len(ids):
                raise serializers.ValidationError('La sélection contient des prédictions introuvables.')
            qs.delete()
        logger.info('Prédictions supprimées: utilisateur=%s nombre=%s', request.user.pk, count)
        return Response({"message": f"{count} prédiction(s) supprimée(s).", "count": count})


class RecommandationViewSet(viewsets.ModelViewSet):
    queryset = Recommandation.objects.all()
    serializer_class = RecommandationSerializer
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    filter_backends = [DjangoFilterBackend]
    filterset_class = RecommandationFilter

    def _check_file_permission(self, request):
        if not is_administrator(request.user):
            raise PermissionDenied('Accès aux pièces jointes réservé aux administrateurs.')

    def create(self, request, *args, **kwargs):
        if 'donnee_appui' in request.FILES:
            self._check_file_permission(request)
        serializer = self.get_serializer(data=request.data)
        if serializer.is_valid():
            if 'donnee_appui' in request.FILES:
                serializer.validated_data['donnee_appui'] = request.FILES['donnee_appui']
            recommandation = serializer.save()
            return StandardResponse.render(
                data=serializer.data,
                message="Recommandation créée avec succès.",
                status_code=201
            )
        return StandardResponse.render(
            data=serializer.errors,
            message="Données invalides.",
            status_code=400
        )

    def update(self, request, *args, **kwargs):
        if 'donnee_appui' in request.data:
            self._check_file_permission(request)
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        if serializer.is_valid():
            if 'donnee_appui' in request.FILES:
                if instance.donnee_appui:
                    try:
                        os.remove(instance.donnee_appui.path)
                    except (OSError, ValueError):
                        pass
                serializer.validated_data['donnee_appui'] = request.FILES['donnee_appui']
            serializer.save()
            return StandardResponse.render(
                data=serializer.data, message="Recommandation mise à jour.", status_code=200
            )
        return StandardResponse.render(
            data=serializer.errors, message="Données invalides.", status_code=400
        )

    @action(detail=True, methods=['post'])
    def apply(self, request, pk=None):
        recommandation = self.get_object()
        recommandation.apply(user=request.user)
        return StandardResponse.render(
            message="Recommandation appliquée avec succès.", status_code=200
        )

    @action(detail=True, methods=['post'], url_path='upload-file')
    def upload_file(self, request, pk=None):
        self._check_file_permission(request)
        recommandation = self.get_object()
        if 'file' not in request.FILES:
            return StandardResponse.render(message="Aucun fichier fourni.", status_code=400)
        file = validate_support_file(request.FILES['file'])
        if recommandation.donnee_appui:
            try:
                os.remove(recommandation.donnee_appui.path)
            except (OSError, ValueError):
                pass
        recommandation.donnee_appui = file
        recommandation.save()
        return StandardResponse.render(
            data={
                'id': recommandation.id,
                'file_name': file.name,
                'file_size': file.size,
            },
            message="Fichier uploadé.", status_code=200
        )

    @action(detail=True, methods=['get'], url_path='download-file')
    def download_file(self, request, pk=None):
        self._check_file_permission(request)
        recommandation = self.get_object()
        if not recommandation.donnee_appui:
            return StandardResponse.render(message="Aucun fichier associé.", status_code=404)
        file_path = recommandation.donnee_appui.path
        if not os.path.exists(file_path):
            return StandardResponse.render(message="Fichier introuvable.", status_code=404)
        return FileResponse(open(file_path, 'rb'), as_attachment=True, filename=os.path.basename(file_path), content_type='application/octet-stream')

    @action(detail=True, methods=['delete'], url_path='delete-file')
    def delete_file(self, request, pk=None):
        self._check_file_permission(request)
        recommandation = self.get_object()
        if not recommandation.donnee_appui:
            return StandardResponse.render(message="Aucun fichier associé.", status_code=404)
        try:
            os.remove(recommandation.donnee_appui.path)
        except (OSError, ValueError):
            pass
        recommandation.donnee_appui = None
        recommandation.save()
        return StandardResponse.render(message="Fichier supprimé.", status_code=200)

    @action(detail=True, methods=['get'], url_path='file-info')
    def file_info(self, request, pk=None):
        self._check_file_permission(request)
        recommandation = self.get_object()
        if not recommandation.donnee_appui:
            return StandardResponse.render(message="Aucun fichier associé.", status_code=404)
        file_path = recommandation.donnee_appui.path
        exists = os.path.exists(file_path)
        return StandardResponse.render(data={
            'file_name': os.path.basename(file_path),
            'file_exists': exists,
            'file_size': os.path.getsize(file_path) if exists else None,
            'content_type': mimetypes.guess_type(file_path)[0] if exists else None,
        }, status_code=200)

