"""Chiffrement de la clé API (Fernet).

La clé de chiffrement vient de `LLM_CONFIG_ENCRYPTION_KEY`, une variable dédiée : elle n'est pas dérivée de
`SECRET_KEY`, pour qu'une rotation de l'une n'invalide pas l'autre. Aucun message d'erreur ne contient de secret.
Générer une clé : python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
"""
from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings


class EncryptionUnavailable(Exception):
    """La variable est absente ou n'est pas une clé Fernet valide."""


class DecryptionFailed(Exception):
    """Le contenu stocké ne se déchiffre pas avec la clé actuelle (clé changée, donnée corrompue)."""


def _fernet():
    raw = (getattr(settings, 'LLM_CONFIG_ENCRYPTION_KEY', '') or '').strip()
    if not raw:
        raise EncryptionUnavailable()
    try:
        return Fernet(raw.encode('ascii'))
    except (ValueError, TypeError, UnicodeEncodeError):
        raise EncryptionUnavailable() from None


def encryption_available():
    try:
        _fernet()
    except EncryptionUnavailable:
        return False
    return True


def encrypt(plain):
    return _fernet().encrypt(plain.encode('utf-8')).decode('ascii')


def decrypt(token):
    try:
        return _fernet().decrypt(token.encode('ascii')).decode('utf-8')
    except (InvalidToken, ValueError, UnicodeError):
        raise DecryptionFailed() from None
