from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from .models import Alerte, Notification
from .selectors import visible_alerts
from .serializers import AlerteSerializer, NotificationSerializer
from apps.accounts.permissions import IsApplicationAdministrator
from apps.core.utils import StandardResponse
from rest_framework import serializers
from django.db import transaction
import logging

logger = logging.getLogger(__name__)



class AlerteViewSet(viewsets.ModelViewSet):
    serializer_class = AlerteSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        qs = visible_alerts(self.request.user)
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


ACTIVITY_LIMIT = 500


def _activity_action(titre):
    """`Notification.creer` suffixe le titre par « -- d'un(e) <catégorie> » : seul l'intitulé de l'action est gardé."""
    return (titre or '').split(' -- ', 1)[0].strip() or 'Notification'


def _actor_name(user):
    if user is None:
        return None
    full_name = f'{user.first_name} {user.last_name}'.strip()
    return full_name or user.email or user.username


class ActiviteListView(APIView):
    """Journal d'activité du tableau de bord administrateur (lecture seule).

    Remplace l'ancien modèle `Activite` (supprimé par la migration 0002) : les actions sont
    tracées comme notifications (CRUD génériques via `apps.core.activity`, entrées et sorties
    de stock, comptes créés par un administrateur). Toutes les notifications, de tous les
    utilisateurs, les plus récentes d'abord.
    """
    permission_classes = [IsAuthenticated, IsApplicationAdministrator]

    def get(self, request):
        notifications = Notification.objects.select_related('utilisateur').order_by('-creer_le', '-id')[:ACTIVITY_LIMIT]
        data = [
            {
                'id': notification.id,
                'action': _activity_action(notification.titre),
                'details': notification.message,
                'date': notification.creer_le,
                'utilisateur': _actor_name(notification.utilisateur),
            }
            for notification in notifications
        ]
        return StandardResponse.render(data=data, message="Journal d'activité récupéré.")
