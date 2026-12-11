"""Source unique des règles de lecture des ventes, achats et remboursements.

`settings.DOCUMENT_READ_POLICY` :
- `shared` (défaut) : tout utilisateur connecté lit tous les documents de l'entreprise ;
- `owner` : chacun ne lit que les documents qu'il a créés ; l'administrateur voit tout.
Les règles d'écriture (propriétaire ou administrateur) ne sont pas ici et ne dépendent pas de ce réglage.

Toute lecture de ces documents (API, analyses, assistant) passe par ces fonctions : aucun filtre d'accès
n'est écrit ailleurs. `core` n'importe pas `commandes` : l'application enregistre ses modèles au démarrage
(`CommandesConfig.ready()` → `register_document_models`).
"""
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.db.models import Q

from .permissions import is_administrator

SHARED = 'shared'
OWNER = 'owner'
_MODELS = {}


def register_document_models(*, sale, sale_line, purchase, purchase_line, refund):
    """Appelé par l'application `commandes` au démarrage."""
    _MODELS.update(sale=sale, sale_line=sale_line, purchase=purchase, purchase_line=purchase_line, refund=refund)


def _model(role):
    try:
        return _MODELS[role]
    except KeyError:
        raise ImproperlyConfigured("Les modèles de documents ne sont pas enregistrés (application commandes absente ?).") from None


def read_policy():
    policy = getattr(settings, 'DOCUMENT_READ_POLICY', SHARED)
    if policy not in (SHARED, OWNER):
        raise ImproperlyConfigured(f"DOCUMENT_READ_POLICY doit valoir 'shared' ou 'owner' (reçu : {policy!r}).")
    return policy


def _reads_everything(user):
    return read_policy() == SHARED or is_administrator(user)


def _visible(role, user, owner_lookup):
    queryset = _model(role).objects.all()
    if not (user and user.is_authenticated):
        return queryset.none()
    if _reads_everything(user):
        return queryset
    return queryset.filter(**{owner_lookup: user})


def visible_sales(user):
    return _visible('sale', user, 'utilisateur')


def visible_sale_lines(user):
    return _visible('sale_line', user, 'donnee_vente__utilisateur')


def visible_purchases(user):
    return _visible('purchase', user, 'utilisateur')


def visible_purchase_lines(user):
    return _visible('purchase_line', user, 'bon_commande__utilisateur')


def visible_refunds(user):
    """Un remboursement suit son document source (vente ou achat). En mode `owner`, un remboursement
    sans document source (« Retour ») n'est visible que de l'administrateur."""
    refund = _model('refund')
    queryset = refund.objects.all()
    if not (user and user.is_authenticated):
        return queryset.none()
    if _reads_everything(user):
        return queryset
    return queryset.filter(
        Q(source_type=refund.TypeSource.VENTE, source_id__in=visible_sales(user).values('pk'))
        | Q(source_type=refund.TypeSource.ACHAT, source_id__in=visible_purchases(user).values('pk'))
    )
