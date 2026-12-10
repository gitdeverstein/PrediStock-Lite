from django.db import transaction
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import viewsets

from .serializers import DynamicModelSerializer
from apps.core.utils import StandardResponse
from apps.core.activity import record_activity


class GenericCRUDViewSet(viewsets.ModelViewSet):
    """
    ViewSet de base — toutes les vues héritent de celui-ci.
    Injecte automatiquement notifications et activités sur create/update.
    """
    model = None
    serializer_class = None
    queryset = None
    fields = '__all__'
    filter_backends = [DjangoFilterBackend]
    filterset_class = None

    def get_queryset(self):
        if self.queryset is not None:
            return self.queryset.all()
        if self.model is None:
            raise ValueError("'model' doit être défini dans la classe héritée.")
        return self.model.objects.all()

    def get_serializer_class(self):
        if self.serializer_class is not None:
            return self.serializer_class
        if self.model is None:
            raise ValueError("'model' doit être défini dans la classe héritée.")
        return DynamicModelSerializer.for_model(self.model, self.fields)

    def _get_model_name(self, instance=None):
        if self.model:
            return self.model.__name__
        if instance:
            return instance.__class__.__name__
        return "Objet"

    def _log(self, request, action_label, instance):
        """Enregistre une notification et une activité — seulement si authentifié."""
        if not request.user or not request.user.is_authenticated:
            return
        model_name = self._get_model_name(instance)
        object_nom = getattr(instance, 'nom', None) or getattr(instance, 'name', str(instance))
        record_activity(request.user, action_label, model_name, object_nom)

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        return StandardResponse.render(
            data=response.data,
            message="Liste des objets récupérée avec succès",
            status_code=200
        )

    def retrieve(self, request, *args, **kwargs):
        response = super().retrieve(request, *args, **kwargs)
        return StandardResponse.render(
            data=response.data, message="Objet récupéré", status_code=200
        )

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        if serializer.is_valid():
            self.perform_create(serializer)
            obj = serializer.instance
            self._log(request, "Création", obj)
            return StandardResponse.render(
                data=serializer.data, message="Objet créé avec succès", status_code=201
            )
        return StandardResponse.render(
            data=serializer.errors,
            message="Données invalides",
            status_code=400
        )

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        if serializer.is_valid():
            self.perform_update(serializer)
            obj = serializer.instance
            self._log(request, "Modification", obj)
            return StandardResponse.render(
                data=serializer.data, message="Objet modifié avec succès", status_code=200
            )
        return StandardResponse.render(
            data=serializer.errors,
            message="Données invalides",
            status_code=400
        )
