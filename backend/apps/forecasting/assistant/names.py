"""Index des noms connus du chat, construit une fois puis réutilisé.

Deux niveaux : une copie dans le processus (aucun coût) et une copie dans le cache Django (partagée entre
processus si le cache l'est). Une modification d'un produit, d'un fournisseur ou d'une catégorie invalide l'index
(signaux post_save / post_delete) ; en plus, une empreinte légère (nombre de lignes actives et dernière
modification) est relue à chaque question, pour les changements faits dans un autre processus (imports en tâche
de fond) ou par des mises à jour en masse qui n'émettent pas de signal ; elle est relue au plus toutes les
FRESHNESS_SECONDS secondes. Les variations de stock (`.update()` sans signal ni `updated_at`) ne reconstruisent rien.
"""
import threading
import time

from django.core.cache import cache
from django.db.models import Count, Max

from apps.catalogue.models import Category, Product, Supplier

from .understanding import NameIndex

GENERATION_KEY = 'chat:names:generation'
INDEX_KEY = 'chat:names:index:{fingerprint}'
TIMEOUT = 24 * 3600
# Délai maximal pour voir un changement fait dans un autre processus (dans ce processus : immédiat, par signal).
FRESHNESS_SECONDS = 5
MODELS = (Product, Supplier, Category)

_local = {'fingerprint': None, 'index': None, 'checked_at': 0.0}
_lock = threading.Lock()


def fingerprint():
    """Empreinte des noms actifs : change dès qu'un nom est ajouté, modifié, désactivé ou supprimé."""
    parts = [str(cache.get(GENERATION_KEY, 0))]
    for model in MODELS:
        state = model.objects.filter(is_active=True).aggregate(n=Count('pk'), last=Max('updated_at'))
        parts.append(f"{state['n']}@{state['last'].timestamp() if state['last'] else 0}")
    return '|'.join(parts)


def build():
    return NameIndex.from_rows(
        products=Product.objects.filter(is_active=True).values_list('pk', 'name'),
        suppliers=Supplier.objects.filter(is_active=True).values_list('pk', 'name'),
        categories=Category.objects.filter(is_active=True).values_list('pk', 'name'),
    )


def name_index():
    """Index à jour : copie du processus, sinon du cache Django, sinon reconstruit depuis la base."""
    if _local['index'] is not None and time.monotonic() - _local['checked_at'] < FRESHNESS_SECONDS:
        return _local['index']
    current = fingerprint()
    if _local['fingerprint'] == current:
        _local['checked_at'] = time.monotonic()
        return _local['index']
    with _lock:
        if _local['fingerprint'] == current:
            return _local['index']
        key = INDEX_KEY.format(fingerprint=current)
        index = cache.get(key)
        if index is None:
            index = build()
            cache.set(key, index, TIMEOUT)
        _local.update(fingerprint=current, index=index, checked_at=time.monotonic())
        return index


def invalidate(**kwargs):
    """Récepteur de signal : l'index sera reconstruit à la prochaine question."""
    try:
        cache.incr(GENERATION_KEY)
    except ValueError:
        cache.set(GENERATION_KEY, 1, None)
    _local.update(fingerprint=None, index=None, checked_at=0.0)
