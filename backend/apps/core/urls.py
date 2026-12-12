from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .llm import views as llm_views
from .operations import BackupRunView, BackupStatusView, JobViewSet, SystemSettingsView

router = DefaultRouter()
router.register(r'jobs', JobViewSet, basename='job')

urlpatterns = [
    path('settings/', SystemSettingsView.as_view(), name='system-settings'),
    path('backups/', BackupStatusView.as_view(), name='backup-status'),
    path('backups/run/', BackupRunView.as_view(), name='backup-run'),
    path('llm/config/', llm_views.ConfigView.as_view(), name='llm-config'),
    path('llm/config/key/', llm_views.KeyView.as_view(), name='llm-key'),
    path('llm/config/refresh/', llm_views.RefreshView.as_view(), name='llm-refresh'),
    path('llm/config/model/', llm_views.ModelView.as_view(), name='llm-model'),
    path('llm/config/assignment/', llm_views.AssignmentView.as_view(), name='llm-assignment'),
    path('llm/config/assignment/<str:feature>/', llm_views.UnassignView.as_view(), name='llm-unassign'),
    path('llm/config/probe-vision/', llm_views.ProbeVisionView.as_view(), name='llm-probe-vision'),
    path('llm/config/chat/', llm_views.ChatSwitchView.as_view(), name='llm-chat'),
    path('llm/usage/', llm_views.UsageView.as_view(), name='llm-usage'),
    path('llm/status/', llm_views.StatusView.as_view(), name='llm-status'),
    path('', include(router.urls)),
]
