from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import ActiviteListView, AlerteViewSet, NotificationViewSet

router = DefaultRouter()

router.register(r'alertes',       AlerteViewSet,       basename='alerte')
router.register(r'notifications', NotificationViewSet, basename='notification')

urlpatterns = [
    path('activites/', ActiviteListView.as_view(), name='notifications_activites'),
    path('', include(router.urls)),
]