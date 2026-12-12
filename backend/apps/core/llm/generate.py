"""Génération de texte chez les quatre fournisseurs, avec lecture de l'usage (tokens).

Même sécurité que `providers.py` : hôtes fixes, redirections jamais suivies, clé en en-tête, erreurs réduites à un
code (`ProviderError`). Noms de champs : Gemini `usageMetadata.promptTokenCount / candidatesTokenCount /
totalTokenCount` (confirmé) ; Anthropic `usage.input_tokens / output_tokens` ; Mistral et OpenAI
`usage.prompt_tokens / completion_tokens`. Un champ absent compte 0 : la mesure est alors incomplète, jamais fausse
par excès. Les appels n'ont jamais été faits en réel : voir la liste « non vérifié » du chantier.
"""
import base64

import requests

from .providers import ProviderError, rate_limits_from

GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent'
ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages'
MISTRAL_URL = 'https://api.mistral.ai/v1/chat/completions'
OPENAI_URL = 'https://api.openai.com/v1/chat/completions'
ANTHROPIC_DEFAULT_MAX_TOKENS = 4096  # Anthropic exige un plafond de sortie
MAX_BODY_BYTES = 5_000_000
_PARSE_ERRORS = (KeyError, IndexError, TypeError, AttributeError, ValueError)


def _count(value):
    return value if isinstance(value, int) and not isinstance(value, bool) and value >= 0 else 0


# Requête refusée telle quelle (modèle ou entrée non pris en charge, par exemple une image) : ce n'est pas une panne.
REJECTED_STATUSES = (400, 404, 413, 422)


def _post(url, headers, body, timeout, invalid_statuses=(401, 403)):
    try:
        response = requests.post(url, headers={'Content-Type': 'application/json', **headers}, json=body,
                                 timeout=timeout, allow_redirects=False)
        response.raise_for_status()
    except requests.Timeout:
        raise ProviderError('timeout') from None
    except requests.HTTPError as error:
        status = getattr(error.response, 'status_code', None)
        limits = rate_limits_from(getattr(error.response, 'headers', None))
        if status in invalid_statuses:
            raise ProviderError('invalid_key', limits) from None
        if status in REJECTED_STATUSES:
            raise ProviderError('rejected', limits) from None
        raise ProviderError('rate_limited' if status == 429 else 'unreachable', limits) from None
    except requests.RequestException:
        raise ProviderError('unreachable') from None
    status = response.status_code
    if isinstance(status, int) and 300 <= status < 400:
        raise ProviderError('bad_response')
    try:
        content = response.content
        if isinstance(content, (bytes, bytearray)) and len(content) > MAX_BODY_BYTES:
            raise ProviderError('bad_response')
        data = response.json()
    except ValueError:
        raise ProviderError('bad_response') from None
    return data, rate_limits_from(response.headers)


def _result(text, input_tokens, output_tokens, rate_limits=None):
    return {'text': text, 'input_tokens': _count(input_tokens), 'output_tokens': _count(output_tokens),
            'rate_limits': rate_limits or {}}


def _data_url(image):
    data, media_type = image
    return f'data:{media_type};base64,{base64.b64encode(data).decode("ascii")}'


def _gemini(key, model, prompt, image, json_output, max_output_tokens, temperature, timeout):
    parts = []
    if image:
        parts.append({'inlineData': {'mimeType': image[1], 'data': base64.b64encode(image[0]).decode('ascii')}})
    parts.append({'text': prompt})
    config = {}
    if json_output:
        config['responseMimeType'] = 'application/json'
    if temperature is not None:
        config['temperature'] = temperature
    if max_output_tokens:
        config['maxOutputTokens'] = max_output_tokens
    body = {'contents': [{'role': 'user', 'parts': parts}]}
    if config:
        body['generationConfig'] = config
    data, limits = _post(GEMINI_URL.format(model=model), {'x-goog-api-key': key}, body, timeout, invalid_statuses=(400, 401, 403))
    try:
        candidate = data['candidates'][0]
        if candidate.get('finishReason') != 'STOP':
            raise ProviderError('incomplete')
        text = ''.join(part['text'] for part in candidate['content']['parts']
                       if not part.get('thought') and isinstance(part.get('text'), str))
        usage = data.get('usageMetadata') or {}
        prompt_tokens = _count(usage.get('promptTokenCount'))
        output = _count(usage.get('candidatesTokenCount'))
        total = _count(usage.get('totalTokenCount'))
        # Le total couvre aussi la réflexion du modèle quand elle existe : on en déduit la sortie facturable.
        return _result(text, prompt_tokens, max(output, total - prompt_tokens), limits)
    except _PARSE_ERRORS:
        raise ProviderError('bad_response') from None


def _anthropic(key, model, prompt, image, json_output, max_output_tokens, temperature, timeout):
    content = []
    if image:
        content.append({'type': 'image', 'source': {'type': 'base64', 'media_type': image[1],
                                                    'data': base64.b64encode(image[0]).decode('ascii')}})
    content.append({'type': 'text', 'text': prompt})
    body = {'model': model, 'max_tokens': max_output_tokens or ANTHROPIC_DEFAULT_MAX_TOKENS,
            'messages': [{'role': 'user', 'content': content}]}
    if temperature is not None:
        body['temperature'] = temperature
    data, limits = _post(ANTHROPIC_URL, {'x-api-key': key, 'anthropic-version': '2023-06-01'}, body, timeout)
    try:
        blocks = data['content']  # d'abord la forme : une réponse sans contenu est mal formée, pas incomplète
        if data.get('stop_reason') not in ('end_turn', 'stop_sequence'):
            raise ProviderError('incomplete')
        text = ''.join(block['text'] for block in blocks
                       if block.get('type') == 'text' and isinstance(block.get('text'), str))
        usage = data.get('usage') or {}
        return _result(text, usage.get('input_tokens'), usage.get('output_tokens'), limits)
    except _PARSE_ERRORS:
        raise ProviderError('bad_response') from None


def _chat_completions(url, key, model, prompt, image, json_output, token_field, temperature, max_output_tokens,
                      timeout):
    content = [{'type': 'text', 'text': prompt}]
    if image:
        # OpenAI attend {'url': ...} ; Mistral accepte aussi cette forme objet.
        content.append({'type': 'image_url', 'image_url': {'url': _data_url(image)}})
    body = {'model': model, 'messages': [{'role': 'user', 'content': content if image else prompt}]}
    if json_output:
        body['response_format'] = {'type': 'json_object'}
    if max_output_tokens:
        body[token_field] = max_output_tokens
    if temperature is not None:
        body['temperature'] = temperature
    data, limits = _post(url, {'Authorization': f'Bearer {key}'}, body, timeout)
    try:
        choice = data['choices'][0]
        if choice.get('finish_reason') != 'stop':
            raise ProviderError('incomplete')
        text = choice['message']['content']
        if isinstance(text, list):  # Mistral peut renvoyer des morceaux
            text = ''.join(chunk['text'] for chunk in text if isinstance(chunk, dict) and isinstance(chunk.get('text'), str))
        if not isinstance(text, str):
            raise ProviderError('bad_response')
        usage = data.get('usage') or {}
        return _result(text, usage.get('prompt_tokens'), usage.get('completion_tokens'), limits)
    except _PARSE_ERRORS:
        raise ProviderError('bad_response') from None


def _mistral(key, model, prompt, image, json_output, max_output_tokens, temperature, timeout):
    return _chat_completions(MISTRAL_URL, key, model, prompt, image, json_output, 'max_tokens', temperature,
                             max_output_tokens, timeout)


def _openai(key, model, prompt, image, json_output, max_output_tokens, temperature, timeout):
    # Les modèles de raisonnement refusent `temperature` et `max_tokens` : on n'envoie jamais la température ici.
    return _chat_completions(OPENAI_URL, key, model, prompt, image, json_output, 'max_completion_tokens', None,
                             max_output_tokens, timeout)


GENERATORS = {'gemini': _gemini, 'anthropic': _anthropic, 'mistral': _mistral, 'openai': _openai}


def generate(provider_id, key, model, prompt, *, image=None, json_output=False, max_output_tokens=None,
             temperature=None, timeout=20.0):
    """Renvoie {'text', 'input_tokens', 'output_tokens', 'rate_limits'}. `image` : (octets, type MIME). Lève `ProviderError`."""
    generator = GENERATORS.get(provider_id)
    if generator is None:
        raise ProviderError('unsupported_provider')
    return generator(key, model, prompt, image, json_output, max_output_tokens, temperature, timeout)
