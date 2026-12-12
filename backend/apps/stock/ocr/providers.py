import os, json, base64, logging
import re
import urllib.request
import urllib.error
from .extraction import _parse_vision_json, VISION_PROMPT
logger = logging.getLogger(__name__)

def _http_post(url: str, headers: dict, payload: dict, timeout: int = 60) -> dict:
    """POST JSON via urllib (stdlib pure — aucune dépendance externe)."""
    data = json.dumps(payload).encode("utf-8")
    req  = urllib.request.Request(url, data=data, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Service OCR indisponible (HTTP {e.code}).") from e


def _ocr_with_mistral(img_bytes: bytes, media_type: str = "image/png") -> list:
    """
    OCR via Mistral Pixtral (pixtral-12b-2409) — appel HTTP direct, sans SDK.
    Clé API : variable d'environnement MISTRAL_API_KEY dans le .env
    Gratuit  : https://console.mistral.ai
    """
    api_key = os.environ.get("MISTRAL_API_KEY", "").strip()
    if not api_key:
        raise EnvironmentError("MISTRAL_API_KEY absente du .env")

    img_b64  = base64.standard_b64encode(img_bytes).decode("utf-8")
    data_url = f"data:{media_type};base64,{img_b64}"

    payload = {
        "model": "pixtral-12b-2409",
        "messages": [{
            "role": "user",
            "content": [
                {"type": "image_url", "image_url": {"url": data_url}},
                {"type": "text",      "text": VISION_PROMPT},
            ],
        }],
    }
    headers = {
        "Content-Type":  "application/json",
        "Authorization": f"Bearer {api_key}",
    }

    resp    = _http_post("https://api.mistral.ai/v1/chat/completions", headers, payload)
    raw     = resp["choices"][0]["message"]["content"].strip()
    results = _parse_vision_json(raw)
    logger.info(f"Mistral Pixtral — {len(results)} ligne(s) extraite(s).")
    return results


def _ocr_with_claude(img_bytes: bytes, media_type: str = "image/png") -> list:
    """
    OCR via Claude Vision (claude-sonnet-4-20250514) — appel HTTP direct, sans SDK.
    Clé API : variable d'environnement ANTHROPIC_API_KEY dans le .env
    """
    api_key = os.environ.get("ANTHROPIC_API_KEY", "").strip()
    if not api_key:
        raise EnvironmentError("ANTHROPIC_API_KEY absente du .env")

    img_b64 = base64.standard_b64encode(img_bytes).decode("utf-8")
    payload = {
        "model":      "claude-sonnet-4-20250514",
        "max_tokens": 1000,
        "messages": [{
            "role": "user",
            "content": [
                {
                    "type":   "image",
                    "source": {
                        "type":       "base64",
                        "media_type": media_type,
                        "data":       img_b64,
                    },
                },
                {"type": "text", "text": VISION_PROMPT},
            ],
        }],
    }
    headers = {
        "Content-Type":      "application/json",
        "x-api-key":         api_key,
        "anthropic-version": "2023-06-01",
    }

    resp    = _http_post("https://api.anthropic.com/v1/messages", headers, payload)
    raw     = resp["content"][0]["text"].strip()
    results = _parse_vision_json(raw)
    logger.info(f"Claude Vision — {len(results)} ligne(s) extraite(s).")
    return results


def _ocr_with_gemini(img_bytes: bytes, media_type: str = "image/png") -> list:
    api_key = os.getenv("OCR_GEMINI_API_KEY", "").strip()
    if not api_key:
        raise EnvironmentError("OCR_GEMINI_API_KEY absente de l’environnement.")
    model = os.getenv("OCR_GEMINI_MODEL", "").strip() or "gemini-3.5-flash-lite"
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]*", model):
        raise ValueError("OCR_GEMINI_MODEL doit être un identifiant de modèle Gemini.")

    payload = {
        "contents": [{"role": "user", "parts": [
            {"inlineData": {"mimeType": media_type, "data": base64.b64encode(img_bytes).decode("ascii")}},
            {"text": VISION_PROMPT},
        ]}],
        "generationConfig": {"responseMimeType": "application/json"},
    }
    response = _http_post(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        {"Content-Type": "application/json", "x-goog-api-key": api_key},
        payload,
    )
    try:
        candidate = response["candidates"][0]
        if candidate.get("finishReason") != "STOP":
            raise ValueError("Génération incomplète.")
        raw = "".join(
            part["text"] for part in candidate["content"]["parts"]
            if not part.get("thought") and isinstance(part.get("text"), str)
        )
        items = json.loads(raw)
        if not isinstance(items, list) or not all(isinstance(item, dict) for item in items):
            raise ValueError("Tableau de lignes attendu.")
    except (KeyError, IndexError, TypeError, AttributeError, ValueError):
        raise RuntimeError("Gemini a renvoyé une réponse OCR vide, invalide ou incomplète.") from None
    results = _parse_vision_json(raw)
    logger.info("Gemini — %d ligne(s) extraite(s).", len(results))
    return results


def _ocr_with_site_config(img_bytes: bytes, media_type: str):
    """OCR via l'IA configurée dans le site (Paramètres > Intelligence artificielle).

    Rend None si le site n'a rien de configuré ou si son modèle ne lit pas les images (inconnu compris) : l'appelant
    passe alors aux variables d'environnement. Lève RuntimeError(code) si l'appel échoue. Mesuré par `call_llm`.
    """
    from apps.core.llm.service import LLMCallError, call_llm, has_credentials
    if not has_credentials(require_vision=True, site_only=True, feature='ocr'):
        return None
    try:
        result = call_llm("ocr", VISION_PROMPT, image=(img_bytes, media_type), json_output=True,
                          require_vision=True, site_only=True, timeout=60.0)
    except LLMCallError as error:
        raise RuntimeError(error.code) from None
    try:
        items = json.loads(result.text)
        if not isinstance(items, list) or not all(isinstance(item, dict) for item in items):
            raise ValueError("Tableau de lignes attendu.")
    except ValueError:
        raise RuntimeError("bad_response") from None
    results = _parse_vision_json(result.text)
    logger.info("IA du site (%s) — %d ligne(s) extraite(s).", result.provider, len(results))
    return results


def _ocr_page_vision(img_bytes: bytes, media_type: str = "image/png") -> list:
    """
    Un fournisseur explicite ne transmet jamais le document à un autre service.
    Le mode auto essaie d'abord l'IA configurée dans le site si son modèle lit les images, puis conserve le
    comportement historique Mistral puis Anthropic.
    """
    selected = os.getenv("OCR_PROVIDER", "auto").strip().lower() or "auto"
    providers = {"gemini": _ocr_with_gemini, "mistral": _ocr_with_mistral, "anthropic": _ocr_with_claude}
    if selected != "auto":
        if selected not in providers:
            raise ValueError("OCR_PROVIDER doit être auto, gemini, mistral ou anthropic.")
        return providers[selected](img_bytes, media_type)

    site_error = None
    try:
        site_results = _ocr_with_site_config(img_bytes, media_type)
        if site_results is not None:
            return site_results
    except RuntimeError as e:
        site_error = str(e)
        logger.warning("IA du site indisponible pour l'OCR (%s) — bascule sur les variables d'environnement.", site_error)

    if os.environ.get("MISTRAL_API_KEY", "").strip():
        try:
            return _ocr_with_mistral(img_bytes, media_type)
        except Exception as e:
            logger.warning(f"Mistral indisponible ({e}) — bascule sur Claude Vision.")
    else:
        logger.info("MISTRAL_API_KEY absente — bascule directe sur Claude Vision.")

    if os.environ.get("ANTHROPIC_API_KEY", "").strip():
        try:
            return _ocr_with_claude(img_bytes, media_type)
        except Exception as e:
            logger.error(f"Claude Vision indisponible : {e}")
            raise

    if site_error:
        raise RuntimeError(f"L'IA configurée dans le site n'a pas répondu ({site_error}) et aucun autre service n'est configuré.")
    raise EnvironmentError(
        "Aucun backend Vision disponible. "
        "Configure une IA dans Paramètres > Intelligence artificielle (modèle capable de lire des images), "
        "ou ajoute MISTRAL_API_KEY (gratuit : console.mistral.ai) ou ANTHROPIC_API_KEY dans ton .env."
    )
