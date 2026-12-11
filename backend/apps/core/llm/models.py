from django.conf import settings
from django.db import models

from .providers import PROVIDER_CHOICES


class LLMConfig(models.Model):
    """Configuration unique de l'IA de texte du site (une seule ligne, clé 1).

    La clé API n'est jamais stockée en clair ni renvoyée : `encrypted_key` est un jeton Fernet, `key_last4` sert
    à l'affichage masqué.
    """
    provider = models.CharField(max_length=20, choices=PROVIDER_CHOICES)
    encrypted_key = models.TextField()
    key_last4 = models.CharField(max_length=4)
    selected_model = models.CharField(max_length=200, blank=True)
    detected_models = models.JSONField(default=list)
    detected_at = models.DateTimeField(null=True, blank=True)
    selection_lost = models.BooleanField(default=False)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                                   related_name='+')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Configuration IA"
        verbose_name_plural = "Configuration IA"

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.provider} …{self.key_last4}"

    @classmethod
    def load(cls):
        return cls.objects.filter(pk=1).first()


class LLMUsage(models.Model):
    """Consommation agrégée par jour, fournisseur, modèle et fonction appelante (chat, ocr…).

    Aucun contenu de prompt ni de réponse. Les tokens sont ceux que le fournisseur annonce dans sa réponse ;
    un champ absent compte 0.
    """
    day = models.DateField()
    provider = models.CharField(max_length=20)
    model = models.CharField(max_length=200)
    feature = models.CharField(max_length=30)
    requests = models.PositiveBigIntegerField(default=0)
    errors = models.PositiveBigIntegerField(default=0)
    input_tokens = models.PositiveBigIntegerField(default=0)
    output_tokens = models.PositiveBigIntegerField(default=0)
    latency_ms_total = models.PositiveBigIntegerField(default=0)
    last_used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['day', 'provider', 'model', 'feature'], name='uniq_llm_usage_day')]
        ordering = ['-day', 'provider', 'model', 'feature']
        verbose_name = "Consommation IA"
        verbose_name_plural = "Consommation IA"
