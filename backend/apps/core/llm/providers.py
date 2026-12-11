"""Registre fermé des fournisseurs d'IA : adresses codées ici, jamais fournies par l'utilisateur.

`list_models(fournisseur, clé)` interroge la route « liste des modèles » et ne garde que les modèles de génération
de texte. Chaque modèle porte `vision` : True / False si le fournisseur le déclare, True si le nom correspond à une
famille connue pour lire des images, None sinon (inconnu : l'OCR ne s'en sert jamais). Les noms de champs de capacité
ne sont pas tous confirmés dans la documentation : la lecture est donc défensive.

Sécurité : hôtes fixes en HTTPS, délais courts, redirections jamais suivies, clé envoyée en en-tête (pas dans l'URL),
et aucune clé dans les messages d'erreur (`ProviderError` ne porte qu'un code).
"""
import re
from collections.abc import Mapping
from dataclasses import dataclass

import requests

TIMEOUT = (5, 10)  # connexion, lecture (secondes)
MAX_PAGES = 5
MAX_MODELS = 500
MAX_BODY_BYTES = 5_000_000
KEY_PATTERN = re.compile(r'^[A-Za-z0-9._\-]{16,300}$')


class ProviderError(Exception):
    """Échec contrôlé. `code` : invalid_format, unsupported_provider, invalid_key, rate_limited, unreachable,
    bad_response."""

    def __init__(self, code, rate_limits=None):
        super().__init__(code)
        self.code = code
        self.rate_limits = rate_limits or {}


RATE_LIMIT_PREFIXES = ('anthropic-ratelimit-', 'x-ratelimit-')
MAX_RATE_LIMIT_HEADERS = 24


def rate_limits_from(headers):
    """Quotas annoncés par le fournisseur, à titre indicatif : seulement les en-têtes `anthropic-ratelimit-*`,
    `x-ratelimit-*` et `retry-after`, valeurs courtes. Gemini n'en renvoie pas (rien de confirmé dans sa doc)."""
    if not isinstance(headers, Mapping):
        return {}
    limits = {}
    for name, value in headers.items():
        lowered = str(name).lower()
        if isinstance(value, str) and (lowered.startswith(RATE_LIMIT_PREFIXES) or lowered == 'retry-after'):
            limits[lowered] = value.strip()[:64]
            if len(limits) >= MAX_RATE_LIMIT_HEADERS:
                break
    return limits


def normalize_key(raw):
    key = (raw or '').strip()
    if not KEY_PATTERN.fullmatch(key):
        raise ProviderError('invalid_format')
    return key


PROVIDER_PREFIXES = (('sk-ant-', 'anthropic'), ('AIza', 'gemini'), ('sk-', 'openai'))  # Mistral : aucun préfixe


def suggest_provider(key):
    """Suggestion d'après le préfixe, du plus précis au plus général."""
    for prefix, provider in PROVIDER_PREFIXES:
        if key.startswith(prefix):
            return provider
    return None


def _get(url, headers, params=None, invalid_statuses=(401, 403)):
    try:
        response = requests.get(url, headers=headers, params=params, timeout=TIMEOUT, allow_redirects=False)
    except requests.RequestException:
        raise ProviderError('unreachable') from None
    status = response.status_code
    if status in invalid_statuses:
        raise ProviderError('invalid_key')
    if status == 429:
        raise ProviderError('rate_limited')
    if status >= 500:
        raise ProviderError('unreachable')
    if status != 200 or len(response.content) > MAX_BODY_BYTES:
        raise ProviderError('bad_response')
    try:
        data = response.json()
    except ValueError:
        raise ProviderError('bad_response') from None
    if not isinstance(data, dict):
        raise ProviderError('bad_response')
    return data


def _items(data, field):
    items = data.get(field)
    if not isinstance(items, list):
        raise ProviderError('bad_response')
    return [item for item in items if isinstance(item, dict)]


def _declared_vision(capabilities):
    if not isinstance(capabilities, dict):
        return None
    for name, value in capabilities.items():
        if 'vision' in name.lower() or 'image' in name.lower():
            if isinstance(value, dict):
                value = value.get('supported')
            if isinstance(value, bool):
                return value
    return None


def _model(model_id, label, declared, inferred):
    vision = declared if declared is not None else (True if inferred(model_id) else None)
    return {'id': model_id, 'label': str(label or model_id)[:120], 'vision': vision}


def _excluded(model_id, tokens):
    lowered = model_id.lower()
    return any(token in lowered for token in tokens)


def _dedupe(models):
    seen, unique = set(), []
    for model in models:
        if model['id'] not in seen:
            seen.add(model['id'])
            unique.append(model)
    return unique[:MAX_MODELS]


# ── Gemini ────────────────────────────────────────────────────────────────
GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models'
GEMINI_NOT_TEXT = ('embedding', 'imagen', 'veo', 'tts', 'image', 'audio', 'live', 'aqa', 'robotics')


def _list_gemini(key):
    models, token = [], None
    for _ in range(MAX_PAGES):
        params = {'pageSize': 1000}
        if token:
            params['pageToken'] = token
        # Gemini répond 400 (et non 401) pour une clé invalide.
        data = _get(GEMINI_URL, {'x-goog-api-key': key}, params, invalid_statuses=(400, 401, 403))
        for item in _items(data, 'models'):
            methods = item.get('supportedGenerationMethods')
            name = str(item.get('name', '')).removeprefix('models/')
            if name and isinstance(methods, list) and 'generateContent' in methods and not _excluded(name, GEMINI_NOT_TEXT):
                models.append(_model(name, item.get('displayName'), None, lambda i: i.startswith('gemini-')))
        token = data.get('nextPageToken')
        if not isinstance(token, str) or not token:
            break
    return _dedupe(models)


# ── Anthropic ─────────────────────────────────────────────────────────────
ANTHROPIC_URL = 'https://api.anthropic.com/v1/models'


def _list_anthropic(key):
    models, after = [], None
    headers = {'x-api-key': key, 'anthropic-version': '2023-06-01'}
    for _ in range(MAX_PAGES):
        params = {'limit': 1000}
        if after:
            params['after_id'] = after
        data = _get(ANTHROPIC_URL, headers, params)
        for item in _items(data, 'data'):
            model_id = str(item.get('id', ''))
            if model_id:
                models.append(_model(model_id, item.get('display_name'), _declared_vision(item.get('capabilities')),
                                     lambda i: i.startswith('claude-') and not i.startswith(('claude-2', 'claude-instant'))))
        after = data.get('last_id')
        if data.get('has_more') is not True or not isinstance(after, str) or not after:
            break
    return _dedupe(models)


# ── Mistral ───────────────────────────────────────────────────────────────
MISTRAL_URL = 'https://api.mistral.ai/v1/models'
MISTRAL_NOT_TEXT = ('embed', 'moderation', 'ocr')


def _list_mistral(key):
    data = _get(MISTRAL_URL, {'Authorization': f'Bearer {key}'})
    models = []
    for item in _items(data, 'data'):
        model_id = str(item.get('id', ''))
        capabilities = item.get('capabilities')
        if not model_id or _excluded(model_id, MISTRAL_NOT_TEXT):
            continue
        if isinstance(capabilities, dict) and capabilities.get('completion_chat') is not True:
            continue
        models.append(_model(model_id, item.get('name'), _declared_vision(capabilities), lambda i: i.startswith('pixtral')))
    return _dedupe(models)


# ── OpenAI : la liste ne dit rien des capacités, on filtre sur le nom ───────
OPENAI_URL = 'https://api.openai.com/v1/models'
OPENAI_TEXT_PREFIXES = ('gpt-', 'chatgpt-', 'o1', 'o3', 'o4')
OPENAI_NOT_TEXT = ('embedding', 'whisper', 'tts', 'dall-e', 'image', 'audio', 'realtime', 'transcribe', 'moderation',
                   'search', 'instruct', 'codex', 'davinci', 'babbage')
OPENAI_VISION_PREFIXES = ('gpt-4o', 'gpt-4.1', 'gpt-4-turbo', 'gpt-5', 'o3', 'o4')


def _list_openai(key):
    data = _get(OPENAI_URL, {'Authorization': f'Bearer {key}'})
    models = []
    for item in _items(data, 'data'):
        model_id = str(item.get('id', ''))
        if model_id.startswith(OPENAI_TEXT_PREFIXES) and not _excluded(model_id, OPENAI_NOT_TEXT):
            models.append(_model(model_id, model_id, None, lambda i: i.startswith(OPENAI_VISION_PREFIXES)))
    return _dedupe(models)


@dataclass(frozen=True)
class Provider:
    id: str
    label: str
    lister: object


PROVIDERS = {
    'gemini': Provider('gemini', 'Google Gemini', _list_gemini),
    'anthropic': Provider('anthropic', 'Anthropic Claude', _list_anthropic),
    'mistral': Provider('mistral', 'Mistral AI', _list_mistral),
    'openai': Provider('openai', 'OpenAI', _list_openai),
}
PROVIDER_CHOICES = tuple((provider.id, provider.label) for provider in PROVIDERS.values())


def list_models(provider_id, key):
    provider = PROVIDERS.get(provider_id)
    if provider is None:
        raise ProviderError('unsupported_provider')
    return provider.lister(key)
