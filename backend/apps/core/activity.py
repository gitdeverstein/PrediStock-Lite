"""Crochet d'activité : `core` émet l'événement, une application métier l'enregistre.

Évite que `core` importe `notifications` : le journal d'activité est branché au démarrage
par `NotificationsConfig.ready()`.
"""
_recorders = []


def register_activity_recorder(recorder):
    """`recorder(user, action_label, model_name, object_name)` est appelé à chaque action CRUD."""
    if recorder not in _recorders:
        _recorders.append(recorder)


def record_activity(user, action_label, model_name, object_name):
    for recorder in _recorders:
        recorder(user, action_label, model_name, object_name)
