from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from .models import Alerte, Notification
from .serializers import AlerteSerializer, NotificationSerializer
from apps.accounts.permissions import IsApplicationAdministrator
from rest_framework import serializers
from django.db import transaction
import logging

logger = logging.getLogger(__name__)



class AlerteViewSet(viewsets.ModelViewSet):
    serializer_class = AlerteSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = Alerte.objects.filter(compteur__gt=-1)
        allowed = {f.name for f in Alerte._meta.get_fields()}
        for param, value in self.request.query_params.items():
            if param in allowed:
                qs = qs.filter(**{param: value})
        return qs

    @action(detail=False, methods=['delete'])
    def bulk_delete(self, request):
        self.check_permissions(request)
        if not IsApplicationAdministrator().has_permission(request, self):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied('Suppression réservée aux administrateurs.')
        class Selection(serializers.Serializer):
            ids = serializers.ListField(child=serializers.IntegerField(min_value=1), allow_empty=False, max_length=1000)
        selection = Selection(data=request.data)
        selection.is_valid(raise_exception=True)
        ids = set(selection.validated_data['ids'])
        with transaction.atomic():
            qs = Alerte.objects.select_for_update().filter(pk__in=ids)
            if qs.count() != len(ids):
                raise serializers.ValidationError('La sélection contient des alertes introuvables.')
            count = qs.count()
            qs.delete()
        logger.info('Alertes supprimées: utilisateur=%s nombre=%s', request.user.pk, count)
        return Response({'message': f"{count} alertes supprimées."})


class NotificationViewSet(viewsets.ModelViewSet):
    serializer_class = NotificationSerializer
    permission_classes = [IsAuthenticated]
    filterset_fields = ['priorite', 'status', 'channel', 'active', 'utilisateur']
    ordering_fields = ['priorite', 'creer_le', 'modifie_le']
    search_fields = ['message', 'status', 'channel']

    def get_queryset(self):
        return Notification.objects.filter(
            utilisateur=self.request.user
        ).order_by('-creer_le')

    @action(detail=False, methods=['post'])
    def tout_marquer_lu(self, request):
        count = self.get_queryset().filter(
            status=Notification.Status.NON_LU
        ).update(status=Notification.Status.LU)
        return Response({'message': f"{count} notifications marquées comme lues."})
