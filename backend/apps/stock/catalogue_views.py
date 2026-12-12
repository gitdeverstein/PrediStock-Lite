"""Vues du catalogue qui manipulent le stock (variantes, entrées/sorties, revenus).

Elles vivent dans `stock` (qui dépend de `catalogue`, jamais l'inverse) et restent
exposées sous le préfixe `api/catalogue/` (voir `catalogue_urls.py`).
"""
import logging
import os

from django.conf import settings
from django.db import transaction
from reportlab.lib import colors
from reportlab.lib.units import inch
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated

from apps.catalogue.models import Product, ProduitDv
from apps.catalogue.serializers import ProduitDvSerializer
from apps.core.filenames import report_filename, stored_path, user_day
from apps.core.models import SystemSettings
from apps.core.pdf import build_advanced_pdf
from apps.core.utils import StandardResponse
from apps.core.views import GenericCRUDViewSet

from .models import MouvementStock
from .services import allocate_stock, record_movement

logger = logging.getLogger(__name__)


# ─── ProduitDv ──────────────────────────────────────────────
class ProduitDvViewSet(GenericCRUDViewSet):
    model = ProduitDv
    serializer_class = ProduitDvSerializer

    def get_queryset(self):
        return ProduitDv.objects.select_related('product').all()

    def create(self, request, *args, **kwargs):
        product_id = request.data.get('product')
        designation = request.data.get('designation')

        try:
            quantity_to_allocate = float(request.data.get('stock_initial', 0) or 0)
        except (ValueError, TypeError):
            quantity_to_allocate = 0

        if not product_id:
            return StandardResponse.render(message="Produit parent requis.", status_code=400)

        try:
            product = Product.objects.get(pk=product_id)
        except Product.DoesNotExist:
            return StandardResponse.render(message="Produit parent introuvable.", status_code=404)

        if quantity_to_allocate > 0:
            if product.unassigned_stock < quantity_to_allocate:
                return StandardResponse.render(
                    message=f"Stock insuffisant pour cette allocation. Disponible (non-alloué) : {product.unassigned_stock} {product.unite_mesure}.",
                    status_code=400
                )

        try:
            with transaction.atomic():
                # Créer le ProduitDv avec nombre initial = 0
                serializer = self.get_serializer(data={
                    'product': product_id,
                    'designation': designation or 'Sans désignation',
                })
                serializer.is_valid(raise_exception=True)
                dv = serializer.save(nombre=0)

                if quantity_to_allocate > 0:
                    allocate_stock(
                        product, dv, quantity_to_allocate, request.user,
                        notes=f"Allocation initiale de {quantity_to_allocate} {product.unite_mesure} pour '{dv.designation}'",
                    )
        except Exception:
            logger.exception("Échec création sous-produit")
            return StandardResponse.render(
                message="Impossible de créer le sous-produit.",
                status_code=500
            )

        return StandardResponse.render(
            data=ProduitDvSerializer(ProduitDv.objects.get(pk=dv.pk)).data,
            message=f"Sous-produit '{dv.designation}' créé avec une allocation de {quantity_to_allocate} {product.unite_mesure}.",
            status_code=201
        )

    def _generer_pdf_mouvement(self, mouvements, type_mouvement, request):
        titre_type = "sorties" if type_mouvement == "OUT" else "entrees"
        data = [["Produit", "Quantité", "Date", "Référence", "Utilisateur"]] + [
            [
                m.produit.name if m.produit else '',
                m.quantity,
                m.timestamp.strftime("%Y-%m-%d") if m.timestamp else '',
                m.referrence or '',
                m.utilisateur.get_full_name().upper() if m.utilisateur else '',
            ]
            for m in mouvements
        ]
        infos = {
            "titre": f"Rapport de {titre_type} de produits",
            "sous_titre": f"Rapport des {titre_type} de produits.",
            "auteur": request.user.get_full_name().upper() or request.user.username.upper(),
            "couleur": colors.lightgoldenrodyellow if type_mouvement == "OUT" else colors.lightgreen,
            "colWidths": [2*inch, inch, inch, 2*inch, 1.5*inch],
        }
        buffer = build_advanced_pdf(data=data, infos={**infos, **SystemSettings.pdf_branding()})
        # Titre et date de l'écran passent par l'URL : le corps de la requête reste celui du mouvement.
        titre_defaut = "Bon de sortie de stock" if type_mouvement == "OUT" else "Bon d'entrée de stock"
        filename = report_filename(
            request.GET.get('titre') or titre_defaut, 'pdf', user_day(request.GET.get('date')))
        stored = stored_path(filename)
        filepath = os.path.join(settings.MEDIA_ROOT, 'rapports', stored)
        os.makedirs(os.path.dirname(filepath), exist_ok=True)
        with open(filepath, 'wb') as f:
            f.write(buffer.read())
        file_url = request.build_absolute_uri(f"{settings.MEDIA_URL}rapports/{stored}")
        return StandardResponse.render(
            data={"url": file_url, "filename": filename},
            message="Opération enregistrée avec succès.",
            status_code=200
        )

    @action(detail=False, methods=['post'])
    @transaction.atomic
    def entree(self, request):
        return self._move_stock(request, incoming=True)

    @action(detail=False, methods=['post'])
    @transaction.atomic
    def sortie(self, request):
        return self._move_stock(request, incoming=False)

    def _move_stock(self, request, incoming):
        from decimal import Decimal
        from rest_framework import serializers
        from apps.notifications.models import Notification

        class Item(serializers.Serializer):
            id = serializers.PrimaryKeyRelatedField(queryset=ProduitDv.objects.all(), required=False)
            is_direct = serializers.BooleanField(default=False)
            nombre = serializers.DecimalField(max_digits=12, decimal_places=3, min_value=Decimal('0.001'), required=False)
            quantite = serializers.DecimalField(max_digits=12, decimal_places=3, min_value=Decimal('0.001'), required=False)
            ref = serializers.CharField(required=False, allow_blank=True, max_length=50)

        class Basket(serializers.Serializer):
            id_produit = serializers.PrimaryKeyRelatedField(queryset=Product.objects.all())
            panier = Item(many=True, allow_empty=False)

        key = 'liste_inserer' if incoming else 'liste_sortie'
        baskets = Basket(data=request.data.get(key, []), many=True, allow_empty=False)
        baskets.is_valid(raise_exception=True)
        movements = []
        quantity_field = 'nombre' if incoming else 'quantite'
        for basket in baskets.validated_data:
            for item in basket['panier']:
                if quantity_field not in item or (not item['is_direct'] and 'id' not in item):
                    raise serializers.ValidationError('Quantité ou variante manquante.')
                variant = None if item['is_direct'] else item['id']
                movements.append(record_movement(
                    produit=basket['id_produit'], produit_dv=variant,
                    movement_type='IN' if incoming else 'OUT',
                    quantity=item[quantity_field],
                    referrence=item.get('ref', ''),
                    reason=request.data.get('raison', 'Entrée via interface' if incoming else 'Sortie via interface'),
                    utilisateur=request.user,
                ))
                Notification.creer(
                    utilisateur=request.user, titre='Entrée de produit' if incoming else 'Sortie de produit',
                    data={'objet_nom': basket['id_produit'].name, 'model_name': 'Product',
                          'notif': 'inséré(e)' if incoming else 'sortie(e)'},
                )
        return self._generer_pdf_mouvement(movements, 'IN' if incoming else 'OUT', request)

    @action(detail=False, methods=['get'])
    def par_produit(self, request):
        product_id = request.query_params.get('product')
        if not product_id:
            return StandardResponse.render(message="Paramètre 'product' requis.", status_code=400)
        qs = self.get_queryset().filter(product__id=product_id)
        return StandardResponse.render(
            data=ProduitDvSerializer(qs, many=True).data, status_code=200
        )


# ─── Revenues ───────────────────────────────────────────────
class RevenueViewSet(GenericCRUDViewSet):
    permission_classes = [IsAuthenticated]

    @action(detail=False, methods=['get'])
    def mensuel(self, request):
        from django.db.models.functions import ExtractMonth
        from collections import defaultdict

        month_names = {
            1: 'Jan', 2: 'Fév', 3: 'Mar', 4: 'Avr', 5: 'Mai', 6: 'Juin',
            7: 'Juil', 8: 'Août', 9: 'Sep', 10: 'Oct', 11: 'Nov', 12: 'Déc'
        }

        sorties = (
            MouvementStock.objects
            .filter(movement_type='OUT', timestamp__isnull=False)
            .annotate(month=ExtractMonth('timestamp'))
            .select_related('produit', 'produit__category')
        )

        data_by_month = defaultdict(lambda: defaultdict(float))
        all_categories = set()

        for s in sorties:
            m_name = month_names.get(s.month, 'Inconnu')
            cat_name = (
                s.produit.category.name
                if s.produit and s.produit.category
                else 'Non catégorisé'
            )
            all_categories.add(cat_name)
            amount = float(s.quantity) * float(s.unit_price or 0)
            data_by_month[m_name][cat_name] += amount

        result = []
        sorted_months = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin',
                         'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc']
        for m in sorted_months:
            if m in data_by_month:
                row = {'month': m}
                row.update(data_by_month[m])
                row['actual'] = sum(data_by_month[m].values())
                for cat in all_categories:
                    if cat not in row:
                        row[cat] = 0
                result.append(row)

        return StandardResponse.render(data=result, message='Revenus mensuels.', status_code=200)
