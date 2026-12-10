from django.urls import include, path
from rest_framework.routers import SimpleRouter

from .views import PDFHistoriqueViewSet, PDFGeneratorViewSet, GeneratedReportViewSet

# Monté sous `api/core/` par config/urls.py : les chemins appelés par le frontend ne changent pas.
router = SimpleRouter()
router.register(r'pdf-historique', PDFHistoriqueViewSet, basename='pdf-historique')
router.register(r'pdf', PDFGeneratorViewSet, basename='pdf')
router.register(r'generated-reports', GeneratedReportViewSet, basename='generated-reports')

urlpatterns = [
    path('', include(router.urls)),
]
