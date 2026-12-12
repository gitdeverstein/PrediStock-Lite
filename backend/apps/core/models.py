from django.db import models
from django.conf import settings
import uuid


class PDFHistorique(models.Model):
    titre = models.CharField(max_length=255)
    utilisateur = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-pk']
        verbose_name = "Historique PDF"
        verbose_name_plural = "Historiques PDF"

    def __str__(self):
        return self.titre

class GeneratedReport(models.Model):
    name = models.CharField(max_length=255)
    report_type = models.CharField(max_length=100)
    format = models.CharField(max_length=20)
    size = models.CharField(max_length=50, blank=True, null=True)
    status = models.CharField(max_length=20, default='Terminé')
    file = models.FileField(upload_to='generated_reports/', null=True, blank=True)
    utilisateur = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True, blank=True
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']
        verbose_name = "Rapport Généré"
        verbose_name_plural = "Rapports Générés"

    def __str__(self):
        return f"{self.name} ({self.format})"


class BackgroundJob(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    kind = models.CharField(max_length=20, choices=[('ocr', 'OCR'), ('forecast', 'Prévision'), ('import', 'Import'),
                                                    ('full_import', 'Import complet')])
    status = models.CharField(max_length=24, default='QUEUED', choices=[(v, v) for v in ('QUEUED', 'RUNNING', 'NEEDS_REVIEW', 'DONE', 'PARTIAL', 'FAILED')])
    params = models.JSONField(default=dict)
    result = models.JSONField(default=dict)
    error = models.TextField(blank=True)
    progress = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)


class SystemSettings(models.Model):
    company_name = models.CharField(max_length=160, default='PrediStock')
    system_name = models.CharField(max_length=160, default='PrediStock Analytics')

    @classmethod
    def pdf_branding(cls):
        """Clés `entreprise` et `systeme` attendues par `apps.core.pdf.build_advanced_pdf`."""
        current = cls.objects.filter(pk=1).first() or cls()
        return {'entreprise': current.company_name, 'systeme': current.system_name}


class BackupRun(models.Model):
    """Une exécution de sauvegarde (apps.core.backup) : créée, inutile (rien n'a changé) ou échouée."""
    class Status(models.TextChoices):
        CREATED = 'CREATED', 'Créée'
        UNCHANGED = 'UNCHANGED', 'Aucune modification'
        FAILED = 'FAILED', 'Échouée'

    class Trigger(models.TextChoices):
        AUTO = 'AUTO', 'Automatique'
        MANUAL = 'MANUAL', 'Manuelle'

    status = models.CharField(max_length=10, choices=Status.choices)
    trigger = models.CharField(max_length=10, choices=Trigger.choices, default=Trigger.AUTO)
    started_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    file_name = models.CharField(max_length=120, blank=True)
    size_bytes = models.BigIntegerField(null=True, blank=True)
    fingerprint = models.CharField(max_length=64, blank=True)
    error = models.TextField(blank=True)

    class Meta:
        ordering = ['-started_at', '-id']


from .llm.models import LLMConfig, LLMUsage  # noqa: E402,F401  (enregistre le modèle auprès de Django)
