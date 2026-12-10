from django.apps import AppConfig

class StockConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.stock'

    def ready(self):
        from . import receivers  # noqa: F401  (branche les récepteurs de signaux)
        from apps.core.jobs import register_job_kind
        register_job_kind('ocr', run='apps.stock.ocr.workflow.extract_draft',
                          confirm='apps.stock.ocr.workflow.confirm_draft')
