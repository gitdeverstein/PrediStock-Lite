from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .operations import JobViewSet, SystemSettingsView

router = DefaultRouter()
router.register(r'jobs', JobViewSet, basename='job')

urlpatterns = [
    path('settings/', SystemSettingsView.as_view(), name='system-settings'),
    path('', include(router.urls)),
]
