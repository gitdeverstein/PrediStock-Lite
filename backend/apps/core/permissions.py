def is_administrator(user):
    """Administrateur applicatif : superutilisateur Django ou rôle `Administrateur`.

    Défini dans `core` (la fonction ne lit que des attributs de l'utilisateur) pour que
    la base technique n'importe pas `accounts`. `apps.accounts.permissions` la réexporte.
    """
    return bool(user and user.is_authenticated and user.is_active and (
        user.is_superuser or user.role == 'Administrateur'
    ))
