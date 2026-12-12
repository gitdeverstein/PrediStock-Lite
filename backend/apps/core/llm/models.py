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
    detected_models = models.JSONField(default=list)
    detected_at = models.DateTimeField(null=True, blank=True)
    # Un modèle par usage : {"ocr"|"chat": {"model": identifiant, "at": date ISO, "by": id de l'administrateur ou null}}.
    assignments = models.JSONField(default=dict, blank=True)
    # Usages dont le modèle a disparu (ou ne lit plus les images) à la dernière actualisation et qui n'ont pas été réaffectés.
    lost_features = models.JSONField(default=list, blank=True)
    # Résultats du test de lecture d'image par modèle : {identifiant: {"state": "yes"|"no", "at": date ISO}}.
    vision_probes = models.JSONField(default=dict, blank=True)
    # Interrupteur du recours IA du chat (en plus de la variable CHAT_LLM_ENABLED) ; désactivé par défaut. L'activer
    # exige d'avoir accepté que le texte tapé dans le chat parte chez le fournisseur.
    chat_enabled = models.BooleanField(default=False)
    privacy_accepted_at = models.DateTimeField(null=True, blank=True)
    privacy_accepted_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True,
                                            on_delete=models.SET_NULL, related_name='+')
    # Derniers quotas annoncés par le fournisseur dans ses réponses (indicatif ; vide si le fournisseur n'en donne pas).
    rate_limits = models.JSONField(default=dict, blank=True)
    rate_limits_at = models.DateTimeField(null=True, blank=True)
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

    def assigned_model(self, feature):
        """Identifiant du modèle affecté à un usage (`ocr`, `chat`), ou '' s'il n'y en a pas."""
        entry = (self.assignments or {}).get(feature)
        return entry.get('model', '') if isinstance(entry, dict) else ''

    @property
    def selected_model(self):
        """Compatibilité : le modèle du chat (avant l'affectation par usage, il n'y avait qu'un modèle choisi)."""
        return self.assigned_model('chat')

    @property
    def selection_lost(self):
        return bool(self.lost_features)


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
