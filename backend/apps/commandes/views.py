from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView
from rest_framework.response import Response
from django.db.models import Count, Prefetch, Sum
from django.db import transaction
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from django_filters.rest_framework import DjangoFilterBackend

from apps.core.views import GenericCRUDViewSet
from apps.core import access
from apps.accounts.permissions import IsDocumentOwnerOrAdministrator, is_administrator
from apps.core.utils import StandardResponse
from .models import BonCommande, ContenuDans, DonneeVente, ProduitDonneeVente, Remboursement
from .serializers import (
    BonCommandeSerializer, ContenuDansSerializer,
    DonneeVenteSerializer, ProduitDonneeVenteSerializer,
    RemboursementSerializer,
)
from .filters import BCfilter, ContenuDansFilter, DonneeVenteFilter, RemboursementFilter


def with_lines(queryset, line_model):
    """Charge les lignes et leurs produits en une requête, au lieu de plusieurs par document."""
    lines = line_model.objects.select_related('produit', 'produit_dv')
    return queryset.prefetch_related(Prefetch('lignes', queryset=lines))


class BCViewSet(viewsets.ModelViewSet):
    queryset = BonCommande.objects.select_related('fournisseur', 'utilisateur').all()
    serializer_class = BonCommandeSerializer
    permission_classes = [IsDocumentOwnerOrAdministrator]
    filter_backends = [DjangoFilterBackend]
    filterset_class = BCfilter

    def get_queryset(self):
        queryset = access.visible_purchases(self.request.user).select_related('fournisseur', 'utilisateur')
        # Liste seulement : une écriture ne doit jamais relire des lignes mises en cache.
        return with_lines(queryset, ContenuDans) if self.action == 'list' else queryset

    def perform_create(self, serializer):
        serializer.save(utilisateur=self.request.user)


class ContenuDansViewSet(GenericCRUDViewSet):
    model = ContenuDans
    queryset = ContenuDans.objects.select_related('produit', 'bon_commande').all()
    serializer_class = ContenuDansSerializer
    permission_classes = [IsDocumentOwnerOrAdministrator]
    filter_backends = [DjangoFilterBackend]
    filterset_class = ContenuDansFilter

    def get_queryset(self):
        return access.visible_purchase_lines(self.request.user).select_related('produit', 'bon_commande')


class DonneeVenteViewSet(viewsets.ModelViewSet):
    queryset = DonneeVente.objects.select_related('utilisateur').all().order_by('-date_vente')
    serializer_class = DonneeVenteSerializer
    permission_classes = [IsDocumentOwnerOrAdministrator]
    filter_backends = [DjangoFilterBackend]
    filterset_class = DonneeVenteFilter

    def get_queryset(self):
        queryset = access.visible_sales(self.request.user).select_related('utilisateur').order_by('-date_vente')
        return with_lines(queryset, ProduitDonneeVente) if self.action == 'list' else queryset

    def perform_create(self, serializer):
        serializer.save(utilisateur=self.request.user)

    @action(detail=False, methods=['delete'])
    @transaction.atomic
    def bulk_delete(self, request):
        class Selection(serializers.Serializer):
            ids = serializers.ListField(child=serializers.IntegerField(min_value=1), allow_empty=False, max_length=1000)
        selection = Selection(data=request.data)
        selection.is_valid(raise_exception=True)
        ids = set(selection.validated_data['ids'])
        qs = self.filter_queryset(self.get_queryset()).filter(pk__in=ids)
        if not is_administrator(request.user):
            qs = qs.filter(utilisateur=request.user)
        if qs.count() != len(ids):
            raise PermissionDenied('La sélection contient des ventes inexistantes ou non autorisées.')
        qs.delete()
        return StandardResponse.render(message="Données de vente supprimées.", status_code=200)

    @action(detail=True, methods=['patch'])
    def update_fichier(self, request, pk=None):
        instance = self.get_object()
        if 'donne_supplementaire' not in request.FILES:
            return StandardResponse.render(message="Aucun fichier fourni.", status_code=400)
        if instance.donne_supplementaire:
            try:
                instance.donne_supplementaire.delete(save=False)
            except Exception as e:
                print(f"Erreur suppression ancien fichier : {e}")
        instance.donne_supplementaire = request.FILES['donne_supplementaire']
        instance.save()
        return StandardResponse.render(
            data=DonneeVenteSerializer(instance).data,
            message="Fichier mis à jour.",
            status_code=200
        )


class ProduitDonneeVenteViewSet(GenericCRUDViewSet):
    model = ProduitDonneeVente
    queryset = ProduitDonneeVente.objects.all()
    serializer_class = ProduitDonneeVenteSerializer
    permission_classes = [IsDocumentOwnerOrAdministrator]

    def get_queryset(self):
        return access.visible_sale_lines(self.request.user)


class RemboursementViewSet(viewsets.ModelViewSet):
    queryset = Remboursement.objects.all()
    serializer_class = RemboursementSerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend]
    filterset_class = RemboursementFilter

    def get_queryset(self):
        return access.visible_refunds(self.request.user)

    def _check_source(self, serializer):
        obj = serializer.instance
        source_type = serializer.validated_data.get('source_type', obj.source_type if obj else Remboursement.TypeSource.RETOUR)
        source_id = serializer.validated_data.get('source_id', obj.source_id if obj else None)
        if is_administrator(self.request.user):
            return
        model = {Remboursement.TypeSource.VENTE: DonneeVente, Remboursement.TypeSource.ACHAT: BonCommande}.get(source_type)
        if not model or not source_id or not model.objects.filter(pk=source_id, utilisateur=self.request.user).exists():
            raise PermissionDenied('Document source non autorisé ou introuvable.')

    def perform_create(self, serializer):
        self._check_source(serializer)
        serializer.save()

    def perform_update(self, serializer):
        self._check_source(serializer)
        serializer.save()

    @action(detail=False, methods=['get'])
    def get_by(self, request):
        param = request.query_params.get('param')
        value = request.query_params.get('value')
        if not param or not value:
            return StandardResponse.render(
                message="Paramètre ou valeur manquante.", status_code=400
            )
        try:
            qs = self.get_queryset().filter(**{param: value})
            return StandardResponse.render(
                data=RemboursementSerializer(qs, many=True).data,
                message="Renvois récupérés.", status_code=200
            )
        except Exception:
            return StandardResponse.render(message="Impossible de récupérer les remboursements.", status_code=400)


class PurchaseSalesAnalyticsView(APIView):
    """Aggregated analytics: purchases vs sales with estimated margin."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        purchase_agg = access.visible_purchases(request.user).aggregate(
            total=Sum('montant_total'),
            count=Count('id')
        )
        sales_agg = access.visible_sales(request.user).aggregate(
            total=Sum('montant_total'),
            count=Count('id')
        )

        total_purchases = float(purchase_agg['total'] or 0)
        total_sales = float(sales_agg['total'] or 0)

        data = {
            'total_purchases': round(total_purchases, 2),
            'total_sales': round(total_sales, 2),
            'margin': round(total_sales - total_purchases, 2),
            'purchase_count': purchase_agg['count'] or 0,
            'sale_count': sales_agg['count'] or 0,
        }
        return Response({'success': True, 'data': data})
