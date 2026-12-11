"""Règle de lecture des alertes, partagée par l'API (AlerteViewSet) et le chat."""
from .models import Alerte


def visible_alerts(user):
    """Alertes que `user` peut lire : toutes celles qui ne sont pas masquées (compteur -1), pour tout compte connecté."""
    if not getattr(user, 'is_authenticated', False):
        return Alerte.objects.none()
    return Alerte.objects.filter(compteur__gt=-1)
