from django.dispatch import receiver

from apps.accounts.signals import account_created_by_admin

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
