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
