import os
import logging
logger = logging.getLogger(__name__)

from django.db import transaction
from django.db.models import Sum, Q
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import filters, status
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser

from apps.core.views import GenericCRUDViewSet
from apps.core.utils import StandardResponse
from .signals import product_created
from .filters import CategoryFilter, ProductFilter, SupplierFilter
from .models import Category, Supplier, Product, ProductImage, ProduitDv
from .serializers import (
    CategorySerializer, CategoryCreateSerializer,
    CategoryUpdateSerializer, CategoryListSerializer,
    SupplierSerializer, ProductSerializer,
)


class ProductPagination(PageNumberPagination):
    page_size = 10
    page_size_query_param = 'page_size'
    max_page_size = 100


# ─── Category ───────────────────────────────────────────────
class CategoryViewSet(GenericCRUDViewSet):
    model = Category
    queryset = Category.objects.all()
    serializer_class = CategorySerializer
    permission_classes = [IsAuthenticated]
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_class = CategoryFilter
    search_fields = ['name', 'description']
    ordering_fields = ['name', 'created_at', 'updated_at']
    ordering = ['name']

    def get_serializer_class(self):
        if self.action == 'create':
            return CategoryCreateSerializer
        elif self.action in ['update', 'partial_update']:
            return CategoryUpdateSerializer
        elif self.action == 'list':
            return CategoryListSerializer
        return CategorySerializer

    def get_queryset(self):
        qs = Category.objects.all()
        is_active = self.request.query_params.get('is_active')
        if is_active is not None:
            qs = qs.filter(is_active=is_active.lower() in ['true', '1'])
        return qs

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        serializer = self.get_serializer(queryset, many=True)
        return StandardResponse.render(
            data=serializer.data,
            message="Liste des catégories récupérée avec succès",
            status_code=200
        )

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        return StandardResponse.render(
            data=self.get_serializer(instance).data,
            message="Catégorie récupérée",
            status_code=200
        )

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        if serializer.is_valid():
            with transaction.atomic():
                category = serializer.save()
            return StandardResponse.render(
                data=CategorySerializer(category).data,
                message=f'Catégorie "{category.name}" créée avec succès',
                status_code=status.HTTP_201_CREATED
            )
        return StandardResponse.render(
            data=serializer.errors,
            message="Données invalides",
            status_code=status.HTTP_400_BAD_REQUEST
        )

    def update(self, request, *args, **kwargs):
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        try:
            name, pk = instance.name, instance.id
            instance.delete()
            return StandardResponse.render(
                message=f'Catégorie "{name}" (ID: {pk}) supprimée.',
                status_code=status.HTTP_200_OK
            )
        except Exception:
            logger.exception('Échec suppression catégorie')
            return Response({'success': False, 'message': 'Impossible de supprimer la catégorie.'},
                            status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=['get'])
    def search(self, request):
        query = request.query_params.get('q', '').strip()
        qs = self.get_queryset().filter(
            Q(name__icontains=query) | Q(description__icontains=query)
        ) if query else self.get_queryset()
        return StandardResponse.render(
            data=CategoryListSerializer(qs, many=True).data,
            message=f"Recherche effectuée pour '{query}'",
            status_code=200
        )

    @action(detail=False, methods=['get'])
    def active(self, request):
        qs = self.get_queryset().filter(is_active=True)
        return StandardResponse.render(
            data=CategoryListSerializer(qs, many=True).data,
            message="Liste des catégories actives",
            status_code=200
        )

    @action(detail=True, methods=['post'])
    def toggle_active(self, request, pk=None):
        category = self.get_object()
        try:
            category.is_active = not category.is_active
            category.save()
            etat = "activée" if category.is_active else "désactivée"
            return StandardResponse.render(
                data=CategorySerializer(category).data,
                message=f'Catégorie "{category.name}" {etat}.',
                status_code=200
            )
        except Exception:
            logger.exception('Échec modification catégorie')
            return StandardResponse.render(
                message='Impossible de modifier la catégorie.',
                status_code=status.HTTP_400_BAD_REQUEST
            )


# ─── Supplier ───────────────────────────────────────────────
class SupplierViewSet(GenericCRUDViewSet):
    model = Supplier
    queryset = Supplier.objects.all()
    serializer_class = SupplierSerializer
    filter_backends = [DjangoFilterBackend]
    filterset_class = SupplierFilter

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        serializer = SupplierSerializer(queryset, many=True)
        return StandardResponse.render(
            data=serializer.data,
            message="Liste des objets",
            status_code=200
        )

    def _link_products(self, supplier, products_str):
        if products_str == '':
            supplier.products.clear()
            return
        names = [n.strip() for n in products_str.split(';') if n.strip()]
        matched = Product.objects.filter(name__in=names)
        supplier.products.set(matched)

    def create(self, request, *args, **kwargs):
        products_str = request.data.get('products', '')
        response = super().create(request, *args, **kwargs)
        supplier_id = response.data.get('data', {}).get('id')
        if supplier_id and products_str:
            try:
                supplier = Supplier.objects.get(id=supplier_id)
                self._link_products(supplier, products_str)
            except Supplier.DoesNotExist:
                pass
        return response

    def update(self, request, *args, **kwargs):
        products_str = request.data.get('products', '')
        instance = self.get_object()
        response = super().update(request, *args, **kwargs)
        self._link_products(instance, products_str)
        return response


# ─── Product ────────────────────────────────────────────────
class ProductViewSet(GenericCRUDViewSet):
    model = Product
    queryset = Product.objects.select_related('category', 'supplier').prefetch_related('suppliers').order_by('id')
    serializer_class = ProductSerializer
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    pagination_class = ProductPagination
    filter_backends = [DjangoFilterBackend]
    filterset_class = ProductFilter

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['request'] = self.request
        return context

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        total_stock = queryset.aggregate(total=Sum('current_stock'))['total'] or 0
        page = self.paginate_queryset(queryset)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            result = self.get_paginated_response(serializer.data)
            return StandardResponse.render(
                data={
                    'results': result.data['results'],
                    'count': result.data['count'],
                    'next': result.data['next'],
                    'previous': result.data['previous'],
                    'total_stock': total_stock,
                },
                message="Liste des produits récupérée avec succès",
                status_code=200
            )
        serializer = self.get_serializer(queryset, many=True)
        return StandardResponse.render(data=serializer.data, status_code=200)

    def create(self, request, *args, **kwargs):
        # ─── Recherche combinée produits parents + dérivées ───────────────
        if 'chercher' in request.data:
            terme = request.data['chercher']

            # Produits parents qui matchent
            produits_qs = Product.objects.filter(name__icontains=terme).prefetch_related('suppliers')
            produits_data = []
            for p in produits_qs:
                # Récupérer tous les IDs de fournisseurs (ForeignKey + ManyToMany)
                supplier_ids = list(p.suppliers.values_list('id', flat=True))
                if p.supplier_id:
                    supplier_ids.append(p.supplier_id)
                supplier_ids = list(set(supplier_ids)) # Unicité

                p_data = ProductSerializer(p, context={'request': request}).data
                p_data.update({
                    'is_deriv': False,
                    'parent_id': None,
                    'parent_name': None,
                    'supplier_ids': supplier_ids,
                    'supplier': p.supplier_id, # Garder pour compatibilité
                    'price': float(p.price or 0),
                    'stock': float(p.current_stock)
                })
                produits_data.append(p_data)

            # Dérivées qui matchent
            derivees_qs = ProduitDv.objects.select_related('product', 'product__supplier').prefetch_related('product__suppliers').filter(
                designation__icontains=terme
            )
            derivees_data = []
            for dv in derivees_qs:
                # Récupérer tous les IDs de fournisseurs pour le parent
                supplier_ids = []
                if dv.product:
                    supplier_ids = list(dv.product.suppliers.values_list('id', flat=True))
                    if dv.product.supplier_id:
                        supplier_ids.append(dv.product.supplier_id)
                supplier_ids = list(set(supplier_ids))

                derivees_data.append({
                    'id': dv.id,
                    'name': dv.designation,
                    'price': float(dv.product.price or 0) if dv.product else 0,
                    'is_deriv': True,
                    'parent_name': dv.product.name if dv.product else "N/A",
                    'parent_id': dv.product.id if dv.product else None,
                    'supplier_ids': supplier_ids,
                    'supplier': dv.product.supplier_id if dv.product and dv.product.supplier else None,
                    'stock': float(dv.nombre)
                })

            return StandardResponse.render(
                data=produits_data + derivees_data,
                status_code=200
            )

        # ─── Création normale ─────────────────────────────────────────────
        data = request.data.copy()
        if 'est_perissable' in data:
            val = data['est_perissable']
            data['est_perissable'] = val.lower() == 'true' if isinstance(val, str) else bool(val)

        produit = super().create(request, *args, **kwargs)
        if not produit:
            return StandardResponse.render(message="Erreur lors de la création.", status_code=400)

        product_id = produit.data.get('data', {}).get('id')
        if product_id:
            try:
                product_instance = Product.objects.get(id=product_id)
                for img_file in request.FILES.getlist('product_img'):
                    ProductImage.objects.create(product=product_instance, image=img_file)
                # `stock` s'abonne à ce signal pour tracer le seuil initial.
                product_created.send(
                    sender=ProductViewSet, product=product_instance, user=request.user,
                    threshold=int(data.get('stock_threshold', 0)),
                )
            except Exception as e:
                print(f"Erreur post-création : {e}")
        return produit

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        try:
            product_id = instance.id
            product_name = instance.name

            for pi in instance.images.all():
                try:
                    if pi.image and hasattr(pi.image, 'path') and os.path.isfile(pi.image.path):
                        os.remove(pi.image.path)
                except Exception as e:
                    print(f"[destroy] Erreur suppression image {pi.id}: {e}")
            instance.images.all().delete()

            if instance.product_img:
                try:
                    if hasattr(instance.product_img, 'path') and os.path.isfile(instance.product_img.path):
                        os.remove(instance.product_img.path)
                except Exception as e:
                    print(f"[destroy] Erreur suppression product_img: {e}")
                instance.product_img.delete(save=False)

            instance.produitdv_set.all().delete()
            # Les données de stock liées (seuils, mouvements) sont nettoyées par `stock` (pre_delete).
            instance.delete()

            return StandardResponse.render(
                message=f'Produit "{product_name}" supprimé.',
                status_code=status.HTTP_200_OK
            )
        except Exception:
            logger.exception("Échec suppression produit")
            return StandardResponse.render(
                message="Impossible de supprimer le produit.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR
            )

    @action(detail=False, methods=['get'])
    def stats(self, request):
        all_products = list(Product.objects.all())

        total_rupture = 0
        total_critique = 0
        total_stock_faible = 0

        for p in all_products:
            if p.current_stock == 0:
                total_rupture += 1
            elif p.stock_threshold > 0:
                ratio = p.current_stock / p.stock_threshold
                if ratio <= 0.25:
                    total_critique += 1
                elif ratio <= 0.50:
                    total_stock_faible += 1

        return StandardResponse.render(data={
            'total_produits': Product.objects.count(),
            'total_perissable': Product.objects.filter(est_perissable=True).count(),
            'total_non_perissable': Product.objects.filter(est_perissable=False).count(),
            'total_stock': sum(p.current_stock for p in all_products),
            'total_stock_value': sum(p.current_stock * (p.price or 0) for p in all_products),
            'total_kg': Product.objects.filter(
                unite_mesure__iexact='kg'
            ).aggregate(total=Sum('current_stock'))['total'],
            'total_pieces': Product.objects.filter(
                unite_mesure__in=['Pieces', 'pieces', 'pc']
            ).aggregate(total=Sum('current_stock'))['total'],
            'total_litres': Product.objects.filter(
                unite_mesure__in=['Litres', 'litres', 'L', 'l']
            ).aggregate(total=Sum('current_stock'))['total'],
            'total_stock_faible': total_stock_faible,
            'total_stock_critique': total_critique,
            'total_stock_rupture': total_rupture,
        }, message="Statistiques récupérées.", status_code=200)

    @action(detail=True, methods=['post'], parser_classes=[MultiPartParser, FormParser])
    def upload_image(self, request, pk=None):
        product = self.get_object()

        if 'product_img' not in request.FILES:
            return StandardResponse.render(message="Aucune image fournie.", status_code=400)

        files = request.FILES.getlist('product_img')
        is_first_upload = not product.product_img

        for index, img_file in enumerate(files):
            if index == 0 and is_first_upload:
                product.product_img = img_file
                product.save()
            else:
                ProductImage.objects.create(product=product, image=img_file)

        return StandardResponse.render(
            data=ProductSerializer(product, context={'request': request}).data,
            message=f"{len(files)} image(s) ajoutée(s).",
            status_code=200
        )

    @action(detail=True, methods=['delete'])
    def remove_image(self, request, pk=None):
        product = self.get_object()

        for pi in product.images.all():
            try:
                if pi.image and hasattr(pi.image, 'path') and os.path.isfile(pi.image.path):
                    os.remove(pi.image.path)
            except Exception as e:
                print(f"[remove_image] Erreur suppression fichier ProductImage {pi.id}: {e}")

        product.images.all().delete()

        if product.product_img:
            try:
                if hasattr(product.product_img, 'path') and os.path.isfile(product.product_img.path):
                    os.remove(product.product_img.path)
            except Exception as e:
                print(f"[remove_image] Erreur suppression product_img: {e}")

            product.product_img.delete(save=False)
            product.product_img = None
            product.save(update_fields=['product_img'])

        return StandardResponse.render(
            data=ProductSerializer(product, context={'request': request}).data,
            message="Toutes les images supprimées.",
            status_code=200
        )
