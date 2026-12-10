from django.apps import AppConfig


class ForecastingConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.forecasting'

    def ready(self):
        import apps.forecasting.signals  # noqa
        from apps.core.jobs import register_job_kind
        register_job_kind('forecast', run='apps.forecasting.engine.run_forecast')
        register_job_kind('import', run='apps.forecasting.runner.run_import')
