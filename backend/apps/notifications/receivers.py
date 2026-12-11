from django.dispatch import receiver

from apps.accounts.models import User
from apps.accounts.signals import account_created_by_admin
from apps.core.backup import backup_failed

from .models import Notification


@receiver(account_created_by_admin, dispatch_uid='notifications.account_created_by_admin')
def notify_account_created(sender, creator, user, **kwargs):
    Notification.creer(
        utilisateur=creator,
        data={
            "objet_nom": f"{user.last_name} {user.first_name}",
            "model_name": "User",
            "notif": "Crée",
        },
        priorite=1,
        channel="email",
        type_notification="User",
        titre="Nouvel utilisateur",
    )


@receiver(backup_failed, dispatch_uid='notifications.backup_failed')
def notify_backup_failed(sender, error, **kwargs):
    """Les administrateurs actifs sont prévenus : les données ne partent plus hors du PC."""
    from django.db.models import Q
    admins = User.objects.filter(is_active=True).filter(Q(role='Administrateur') | Q(is_superuser=True))
    Notification.objects.bulk_create([
        Notification(
            utilisateur=admin,
            titre='Sauvegarde automatique échouée',
            message=f"Les données ne sont plus copiées hors du PC. Cause : {error}",
            priorite=2,
            status=Notification.Status.NON_LU,
            active=True,
            type_notification='Système',
        )
        for admin in admins
    ])
