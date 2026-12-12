from django.apps import AppConfig


class DataImportConfig(AppConfig):
    name = 'apps.dataimport'
    label = 'dataimport'

    def ready(self):
        from apps.core.jobs import register_job_kind
        register_job_kind('full_import', run='apps.dataimport.jobs.run_full_import')
