from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .operations import BackupRunView, BackupStatusView, JobViewSet, SystemSettingsView

router = DefaultRouter()
router.register(r'jobs', JobViewSet, basename='job')

urlpatterns = [
    path('settings/', SystemSettingsView.as_view(), name='system-settings'),
    path('backups/', BackupStatusView.as_view(), name='backup-status'),
    path('backups/run/', BackupRunView.as_view(), name='backup-run'),
    path('', include(router.urls)),
]
