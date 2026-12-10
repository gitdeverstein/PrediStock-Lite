from django.apps import AppConfig

class NotificationsConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.notifications'

    def ready(self):
        from apps.core.activity import register_activity_recorder
        from .activity import record_activity
        register_activity_recorder(record_activity)
        from . import receivers  # noqa: F401  (branche les récepteurs de signaux)
