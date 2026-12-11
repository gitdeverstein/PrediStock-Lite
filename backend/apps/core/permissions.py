from rest_framework.permissions import BasePermission


def is_administrator(user):
    """Administrateur applicatif : superutilisateur Django ou rôle `Administrateur`.

    Défini dans `core` (la fonction ne lit que des attributs de l'utilisateur) pour que
    la base technique n'importe pas `accounts`. `apps.accounts.permissions` la réexporte.
    """
    return bool(user and user.is_authenticated and user.is_active and (
        user.is_superuser or user.role == 'Administrateur'
    ))


class IsAdministrator(BasePermission):
    """Équivalent, côté `core`, de `accounts.permissions.IsApplicationAdministrator` : `core` n'importe pas `accounts`."""
    message = "Cette opération est réservée aux administrateurs."

    def has_permission(self, request, view):
        return is_administrator(request.user)
