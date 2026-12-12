"""Fichiers en attente de confirmation (jeton à durée limitée) et progression de l'import en cours.

Tout est écrit dans le dossier privé `DATA_IMPORT_DIR`, hors médias et hors base : pendant la transaction
d'import, rien d'écrit en base n'est visible des autres processus.
"""
import json
import os
import time
import uuid

from .service import work_dir

#: Délai entre la prévisualisation et la confirmation.
TOKEN_SECONDS = 15 * 60
#: Au-delà, un fichier abandonné est supprimé.
PURGE_SECONDS = 2 * 60 * 60


def new_token():
    return uuid.uuid4().hex


def workbook_path(token):
    # `token` vient d'un UUID validé : aucun chemin fourni par le client n'entre ici.
    return work_dir() / f'{token}.xlsx'


def _write_json(name, value):
    """Remplacement atomique : un lecteur ne voit jamais un fichier à moitié écrit."""
    temporary = work_dir() / f'{name}.tmp'
    temporary.write_text(json.dumps(value), encoding='utf-8')
    os.replace(temporary, work_dir() / name)


def _read_json(name):
    try:
        return json.loads((work_dir() / name).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None


def save_token(token, user_id):
    expires = time.time() + TOKEN_SECONDS
    _write_json(f'{token}.json', {'user': user_id, 'expires': expires})
    return expires


def token_is_valid(token, user_id):
    """Jeton connu, non expiré, émis pour cet utilisateur, et fichier toujours là."""
    meta = _read_json(f'{token}.json')
    return bool(meta and meta['user'] == user_id and meta['expires'] > time.time() and workbook_path(token).is_file())


def discard(token):
    for suffix in ('.xlsx', '.json'):
        (work_dir() / f'{token}{suffix}').unlink(missing_ok=True)


def purge(keep=()):
    """Retire les fichiers abandonnés ; `keep` protège ceux d'un import en attente ou en cours."""
    limit = time.time() - PURGE_SECONDS
    for path in work_dir().iterdir():
        token = path.name.split('.')[0].removeprefix('progress-')
        if path.suffix in ('.xlsx', '.json', '.tmp') and token not in keep:
            try:
                if path.stat().st_mtime < limit:
                    path.unlink()
            except OSError:
                pass


def write_progress(token, step, percent):
    try:
        _write_json(f'progress-{token}.json', {'step': step, 'percent': percent})
    except OSError:
        pass  # Windows refuse le remplacement pendant une lecture : la prochaine écriture passera


def read_progress(token):
    return _read_json(f'progress-{token}.json')
