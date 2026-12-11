from django.apps import AppConfig


class ForecastingConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.forecasting'

    def ready(self):
        import apps.forecasting.signals  # noqa
        from apps.core.jobs import register_job_kind
        register_job_kind('forecast', run='apps.forecasting.engine.run_forecast')
        register_job_kind('import', run='apps.forecasting.runner.run_import')
        # Index des noms du chat : invalidé à chaque modification d'un nom connu.
        from django.db.models.signals import post_delete, post_save

        from apps.forecasting.assistant import names
        for model in names.MODELS:
            post_save.connect(names.invalidate, sender=model, dispatch_uid=f'chat-names-save-{model.__name__}')
            post_delete.connect(names.invalidate, sender=model, dispatch_uid=f'chat-names-delete-{model.__name__}')
