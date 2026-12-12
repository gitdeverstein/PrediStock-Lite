"""Opérations sur la configuration IA : enregistrer une clé, actualiser, choisir le modèle, effacer.

Règles : la clé n'est enregistrée qu'après une détection de modèles réussie ; le modèle choisi doit appartenir à la
liste détectée ; un modèle unique est choisi d'office et ne se change pas ; le journal d'audit ne contient jamais la
clé (qui, quand, fournisseur, action).
"""
import logging
import time
from dataclasses import dataclass

from django.conf import settings
from django.db import DatabaseError, transaction
from django.utils import timezone

from . import capabilities, crypto, probe
from .generate import generate
from .models import LLMConfig
from .providers import PROVIDERS, ProviderError, list_models, normalize_key, suggest_provider
from .usage import record_usage

audit_logger = logging.getLogger('predistock.llm.audit')


class LLMConfigError(Exception):
    """Échec contrôlé. `code` : encryption_unavailable, no_models, not_configured, single_model, unknown_model,
    key_unreadable, privacy_not_accepted."""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


def _audit(action, user, provider):
    audit_logger.info('llm_config action=%s provider=%s user=%s', action, provider, getattr(user, 'pk', None))


def audit_failure(action, user, provider, code):
    audit_logger.info('llm_config action=%s_failed provider=%s user=%s code=%s', action, provider,
                      getattr(user, 'pk', None), code)


def _require_config():
    config = LLMConfig.load()
    if config is None:
        raise LLMConfigError('not_configured')
    return config


def _plain_key(config):
    try:
        return crypto.decrypt(config.encrypted_key)
    except crypto.DecryptionFailed:
        raise LLMConfigError('key_unreadable') from None


def _apply_detection(config, models):
    """Met à jour la liste détectée et le modèle choisi (d'office s'il n'y en a qu'un)."""
    ids = [model['id'] for model in models]
    previous = config.selected_model
    config.detected_models = models
    config.detected_at = timezone.now()
    config.vision_probes = {model_id: result for model_id, result in (config.vision_probes or {}).items() if model_id in ids}
    if len(ids) == 1:
        config.selected_model, config.selection_lost = ids[0], False
    elif previous in ids:
        config.selection_lost = False
    else:
        config.selected_model, config.selection_lost = '', bool(previous)


def save_key(provider_id, raw_key, user):
    """Valide la clé en listant les modèles, puis l'enregistre chiffrée. Remplace la configuration existante."""
    if provider_id not in PROVIDERS:
        raise ProviderError('unsupported_provider')
    if not crypto.encryption_available():
        raise LLMConfigError('encryption_unavailable')
    key = normalize_key(raw_key)
    models = list_models(provider_id, key)
    if not models:
        raise LLMConfigError('no_models')
    with transaction.atomic():
        config = LLMConfig.load() or LLMConfig()
        same_provider = config.pk is not None and config.provider == provider_id
        config.provider = provider_id
        config.encrypted_key = crypto.encrypt(key)
        config.key_last4 = key[-4:]
        config.selected_model = config.selected_model if same_provider else ''
        if not same_provider:
            config.vision_probes = {}
        config.rate_limits, config.rate_limits_at = {}, None
        if not same_provider:
            # Un autre fournisseur reçoit les données : l'interrupteur du chat et l'acceptation sont à refaire.
            config.chat_enabled, config.privacy_accepted_at, config.privacy_accepted_by = False, None, None
        config.updated_by = user
        _apply_detection(config, models)
        config.save()
    _audit('save_key', user, provider_id)
    return config


def refresh_models(user):
    config = _require_config()
    models = list_models(config.provider, _plain_key(config))
    if not models:
        raise LLMConfigError('no_models')
    _apply_detection(config, models)
    config.updated_by = user
    config.save()
    _audit('refresh_models', user, config.provider)
    return config


def select_model(model_id, user):
    config = _require_config()
    ids = [model['id'] for model in config.detected_models]
    if len(ids) == 1:
        raise LLMConfigError('single_model')
    if model_id not in ids:
        raise LLMConfigError('unknown_model')
    config.selected_model, config.selection_lost = model_id, False
    config.updated_by = user
    config.save()
    _audit('select_model', user, config.provider)
    return config


def set_chat_enabled(enabled, user, accept_privacy=False):
    """Active ou coupe le recours IA du chat. L'activer exige d'avoir accepté que le texte tapé dans le chat
    (question tronquée à 500 caractères, jamais de donnée de la base) parte chez le fournisseur choisi."""
    config = _require_config()
    if enabled and config.privacy_accepted_at is None:
        if not accept_privacy:
            raise LLMConfigError('privacy_not_accepted')
        config.privacy_accepted_at, config.privacy_accepted_by = timezone.now(), user
    config.chat_enabled = bool(enabled)
    config.updated_by = user
    config.save()
    _audit('chat_enable' if enabled else 'chat_disable', user, config.provider)
    return config


def chat_ai_enabled():
    """Recours IA du chat actif : variable d'environnement CHAT_LLM_ENABLED, ou interrupteur du site."""
    if settings.CHAT_LLM_ENABLED:
        return True
    config = LLMConfig.load()
    return bool(config and config.chat_enabled)


def delete_key(user):
    config = LLMConfig.load()
    if config is not None:
        provider = config.provider
        config.delete()
        _audit('delete_key', user, provider)


def public_state():
    """État affiché à l'administrateur : jamais la clé, seulement sa forme masquée."""
    config = LLMConfig.load()
    state = {'configured': config is not None, 'encryption_available': crypto.encryption_available(),
             'chat_forced_by_env': bool(settings.CHAT_LLM_ENABLED)}
    if config is None:
        return state
    selected = bool(config.selected_model)
    state.update({
        # Ce qui quitte le serveur, pour l'avertissement de confidentialité affiché à l'administrateur.
        'data_sent': {'chat': 'question_text', 'ocr': 'document_images'},
        'chat_enabled': config.chat_enabled,
        'chat_active': selected and (config.chat_enabled or bool(settings.CHAT_LLM_ENABLED)),
        'privacy_accepted_at': config.privacy_accepted_at.isoformat() if config.privacy_accepted_at else None,
        'rate_limits': {'supported': config.provider != 'gemini', 'values': config.rate_limits,
                        'at': config.rate_limits_at.isoformat() if config.rate_limits_at else None,
                        'indicative': True},
        'provider': config.provider,
        'provider_label': PROVIDERS[config.provider].label,
        'key_hint': f'…{config.key_last4}',
        'selected_model': config.selected_model,
        'models': [_public_model(config, model) for model in config.detected_models],
        'detected_at': config.detected_at.isoformat() if config.detected_at else None,
        'single_model': len(config.detected_models) == 1,
        'selection_lost': config.selection_lost,
    })
    return state


def _public_model(config, model):
    vision = vision_of(config, model)
    # `vision` reste un booléen ou None pour l'interface existante ; `vision_state` et `vision_source` disent d'où il vient.
    return {**model, 'vision': {'yes': True, 'no': False}.get(vision['state']), 'vision_state': vision['state'],
            'vision_source': vision['source']}


def get_active_config():
    return LLMConfig.load()


def active_credentials():
    """(fournisseur, clé en clair, modèle choisi), ou None. Réservé aux appels serveur (`call_llm`)."""
    config = LLMConfig.load()
    if config is None or not config.selected_model:
        return None
    try:
        return config.provider, crypto.decrypt(config.encrypted_key), config.selected_model
    except crypto.DecryptionFailed:
        return None


# ── Point d'entrée unique de tout appel IA ────────────────────────────────
MAX_TIMEOUT = 60.0
MAX_OUTPUT_TOKENS = 8192


class LLMCallError(Exception):
    """Échec contrôlé d'un appel IA. `code` : not_configured, timeout, invalid_key, rate_limited, unreachable,
    bad_response, incomplete, rejected, unsupported_provider. Jamais de clé ni de texte du fournisseur dans le message."""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class LLMResult:
    text: str
    input_tokens: int
    output_tokens: int
    provider: str
    model: str
    source: str  # 'site' (configuration saisie dans le site) ou 'env' (variables d'environnement)


def vision_of(config, model):
    """Capacité « lecture d'images » d'un modèle détecté : `{'state', 'source'}` (API, puis test réel, puis table)."""
    return capabilities.supports_vision(config.provider, model, config.vision_probes)


def _resolve(require_vision, fallback, site_only):
    """Configuration du site d'abord ; sinon `fallback` (variables d'environnement) fourni par l'appelant."""
    config = LLMConfig.load()
    if config is not None and config.selected_model:
        chosen = next((m for m in config.detected_models if m.get('id') == config.selected_model), None)
        if not require_vision or (chosen is not None and vision_of(config, chosen)['state'] == capabilities.YES):
            try:
                return config.provider, crypto.decrypt(config.encrypted_key), config.selected_model, 'site'
            except crypto.DecryptionFailed:
                pass
    if fallback and not site_only:
        return (*fallback, 'env')
    return None


def _remember_rate_limits(provider, limits):
    """Derniers quotas annoncés par le fournisseur de la configuration du site (indicatif, jamais bloquant)."""
    if not limits:
        return
    try:
        LLMConfig.objects.filter(pk=1, provider=provider).update(rate_limits=limits, rate_limits_at=timezone.now())
    except DatabaseError:
        pass


def has_credentials(fallback=None, require_vision=False, site_only=False):
    return _resolve(require_vision, fallback, site_only) is not None


def call_llm(feature, prompt, *, image=None, json_output=False, max_output_tokens=None, temperature=None,
             timeout=20.0, require_vision=False, fallback=None, site_only=False):
    """Appel IA unique (chat, OCR…) : choisit la configuration, borne délai et sortie, mesure la consommation.

    - `fallback` : (fournisseur, clé, modèle) issu des variables d'environnement, utilisé seulement sans configuration
      du site exploitable ; `site_only=True` l'interdit (l'OCR explicite ne change jamais de service).
    - `require_vision` : la configuration du site n'est utilisée que si son modèle lit les images (inconnu = non).
    - Lève uniquement `LLMCallError`.
    """
    resolved = _resolve(require_vision, fallback, site_only)
    if resolved is None:
        raise LLMCallError('not_configured')
    return _invoke(feature, resolved, prompt, image=image, json_output=json_output, max_output_tokens=max_output_tokens,
                   temperature=temperature, timeout=timeout)


def _invoke(feature, resolved, prompt, *, image=None, json_output=False, max_output_tokens=None, temperature=None,
            timeout=20.0):
    provider, key, model, source = resolved
    started = time.monotonic()
    try:
        data = generate(provider, key, model, prompt, image=image, json_output=json_output,
                        max_output_tokens=min(max_output_tokens, MAX_OUTPUT_TOKENS) if max_output_tokens else None,
                        temperature=temperature, timeout=min(timeout, MAX_TIMEOUT))
    except ProviderError as error:
        record_usage(feature, provider, model, error=True, latency_ms=(time.monotonic() - started) * 1000)
        if source == 'site':
            _remember_rate_limits(provider, error.rate_limits)
        raise LLMCallError(error.code) from None
    record_usage(feature, provider, model, input_tokens=data['input_tokens'], output_tokens=data['output_tokens'],
                 latency_ms=(time.monotonic() - started) * 1000)
    if source == 'site':
        _remember_rate_limits(provider, data.get('rate_limits'))
    return LLMResult(data['text'], data['input_tokens'], data['output_tokens'], provider, model, source)


PROBE_MAX_TOKENS = 256
PROBE_TIMEOUT = 30.0


def probe_vision(model_id, user):
    """Test de lecture d'image d'un modèle détecté, déclenché par l'administrateur (consomme quelques tokens, comptés
    sous la fonction `probe`). Résultat conclusif mémorisé : `yes` (le code a été relu) ou `no` (mauvaise réponse, ou
    image refusée par le fournisseur). Inconclusif (réseau, délai, quota, clé, réponse tronquée) : lève `ProviderError`
    et ne mémorise rien. Ni l'image ni la réponse ne sont conservées."""
    config = _require_config()
    if model_id not in [model['id'] for model in config.detected_models]:
        raise LLMConfigError('unknown_model')
    key = _plain_key(config)
    image, code = probe.make_probe_image()
    detail = 'wrong_answer'
    try:
        result = _invoke('probe', (config.provider, key, model_id, 'site'), probe.PROBE_PROMPT,
                         image=(image, 'image/png'), max_output_tokens=PROBE_MAX_TOKENS, temperature=0,
                         timeout=PROBE_TIMEOUT)
        if probe.answer_matches(result.text, code):
            detail = 'read'
    except LLMCallError as error:
        if error.code != 'rejected':
            raise ProviderError(error.code) from None
        detail = 'rejected'
    state = capabilities.YES if detail == 'read' else capabilities.NO
    config.vision_probes = {**(config.vision_probes or {}),
                            model_id: {'state': state, 'at': timezone.now().isoformat(), 'detail': detail}}
    config.updated_by = user
    config.save()
    _audit(f'probe_vision_{state}', user, config.provider)
    return {'model': model_id, 'state': state, 'detail': detail}


__all__ = ['audit_failure', 'LLMConfigError', 'LLMCallError', 'LLMResult', 'call_llm', 'has_credentials', 'get_active_config',
           'ProviderError', 'save_key', 'refresh_models', 'select_model', 'delete_key', 'probe_vision', 'vision_of',
           'public_state', 'active_credentials', 'set_chat_enabled', 'chat_ai_enabled', 'suggest_provider']
