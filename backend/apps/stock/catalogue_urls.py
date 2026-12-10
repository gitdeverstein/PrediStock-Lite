from django.urls import include, path
from rest_framework.routers import SimpleRouter

from .catalogue_views import ProduitDvViewSet, RevenueViewSet

# Même préfixe `api/catalogue/` et mêmes noms de routes qu'avant le déplacement.
# SimpleRouter : la racine d'API est déjà fournie par le routeur de `catalogue`.
router = SimpleRouter()
router.register(r'produits-dv', ProduitDvViewSet, basename='produit-dv')
router.register(r'revenues', RevenueViewSet, basename='revenue')

urlpatterns = [
    path('', include(router.urls)),
]
