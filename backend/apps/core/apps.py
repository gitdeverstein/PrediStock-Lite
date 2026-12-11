from django.apps import AppConfig

class CoreConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.core'  # ← doit être 'apps.core' et non juste 'core'

    def ready(self):
        from django.db.models.signals import post_migrate
        from .backup import ensure_schedule
        # `migrate` crée ou retire la sauvegarde planifiée selon PREDISTOCK_BACKUP_DIR.
        post_migrate.connect(ensure_schedule, sender=self, dispatch_uid='core.backup_schedule')