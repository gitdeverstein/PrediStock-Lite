"""Nom des fichiers téléchargés : `nom_du_rapport_JJ_MM_AAAA.ext`.

Seule règle côté serveur ; `frontend/src/lib/filenames.ts` applique la même, et les deux sont
vérifiées avec `filename_cases.json`.
"""
import re
import secrets
import unicodedata
from datetime import date, timedelta

# Garde le chemin enregistré sous les 100 caractères d'un `FileField`, dossier compris.
MAX_STEM = 48
FALLBACK = 'rapport'


def report_filename(title, ext, day=None):
    """Nom sûr pour un en-tête et pour un chemin : uniquement `a-z`, `0-9` et `_`, plus l'extension.

    `title` peut venir du client : tout ce qui n'est pas une lettre ou un chiffre disparaît.
    """
    text = title if isinstance(title, str) else ''
    text = re.sub(r'\.(pdf|csv)$', '', text.strip(), flags=re.IGNORECASE)
    text = text.lower().replace('œ', 'oe').replace('æ', 'ae')
    text = ''.join(c for c in unicodedata.normalize('NFKD', text) if not unicodedata.combining(c))
    stem = re.sub(r'[^a-z0-9]+', '_', text).strip('_')[:MAX_STEM].rstrip('_')
    return f"{stem or FALLBACK}_{(day or date.today()):%d_%m_%Y}.{ext}"


def user_day(value):
    """Date du jour chez l'utilisateur (`AAAA-MM-JJ`).

    Le serveur est en UTC : la date du client n'est retenue qu'à un jour près de la sienne.
    """
    today = date.today()
    try:
        day = date.fromisoformat(value)
    except (TypeError, ValueError):
        return today
    return day if abs(day - today) <= timedelta(days=1) else today


def stored_path(name):
    """Chemin d'enregistrement propre à ce fichier : le même nom le même jour n'écrase rien."""
    return f'{secrets.token_hex(6)}/{name}'
