"""`manage.py qcluster` : la commande de Django Q, rendue arrêtable par Ctrl+C sous Windows.

Avec la commande d'origine, le processus principal attend la fin de ses fils dans un appel que Windows
n'interrompt pas : son gestionnaire de Ctrl+C ne s'exécute jamais, tandis que les fils, eux, sont tués en plein
travail puis relancés. Ici les fils ignorent Ctrl+C et le processus principal, qui le reçoit seul, demande un
arrêt propre : les traitements en cours se terminent d'abord. `django_q` doit rester après `apps.core` dans
`INSTALLED_APPS`, sinon sa commande l'emporte sur celle-ci.
"""
import os

from django_q.cluster import Cluster
from django_q.management.commands.qcluster import Command as DjangoQCommand

WAIT_SECONDS = 1


def _ignore_ctrl_c(ignore):
    """Réglage hérité par les processus lancés ensuite."""
    import ctypes
    ctypes.windll.kernel32.SetConsoleCtrlHandler(None, ignore)


class Command(DjangoQCommand):
    def handle(self, *args, **options):
        if os.name != 'nt' or options.get('run_once'):
            return super().handle(*args, **options)
        if options.get('cluster_name'):
            os.environ['Q_CLUSTER_NAME'] = options['cluster_name']
        cluster = Cluster()
        _ignore_ctrl_c(True)
        try:
            cluster.start()
        finally:
            _ignore_ctrl_c(False)
        self.stdout.write('Ctrl+C pour arrêter (les traitements en cours se terminent d’abord).')
        while cluster.sentinel.is_alive():
            cluster.sentinel.join(WAIT_SECONDS)
