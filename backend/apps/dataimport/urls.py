from django.urls import path

from . import views

urlpatterns = [
    path('preview/', views.PreviewView.as_view(), name='data-import-preview'),
    path('execute/', views.ExecuteView.as_view(), name='data-import-execute'),
    path('status/', views.StatusView.as_view(), name='data-import-current'),
    path('status/<uuid:job_id>/', views.StatusView.as_view(), name='data-import-status'),
    path('status/<uuid:job_id>/skipped/', views.SkippedView.as_view(), name='data-import-skipped'),
]
