from .models import Notification


def record_activity(user, action_label, model_name, object_name):
    """Crée la notification associée à une action CRUD (branchée sur `apps.core.activity`)."""
    Notification.creer(
        utilisateur=user,
        priorite=2,
        titre=f"{action_label} — {model_name}",
        data={
            "model_name": model_name,
            "objet_nom": object_name,
            "notif": action_label,
        },
    )
