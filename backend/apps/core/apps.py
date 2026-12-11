from django.apps import AppConfig

class CoreConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.core'  # ← doit être 'apps.core' et non juste 'core'

    def ready(self):
        from django.db.models.signals import post_migrate
        from .backup import remove_legacy_schedule
        # La sauvegarde automatique tourne dans le serveur web (config/wsgi.py) ; `migrate` retire l'ancienne planification qcluster.
        post_migrate.connect(remove_legacy_schedule, sender=self, dispatch_uid='core.backup_schedule')