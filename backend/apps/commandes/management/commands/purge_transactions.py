"""Explicit development maintenance; never called by a request handler."""
from pathlib import Path
import sqlite3
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction, connection
from apps.stock.models import MouvementStock
from apps.stock.services import purge_movements
from apps.commandes.models import BonCommande, DonneeVente

@transaction.atomic
def purge_transaction_data():
    # A global reset is the sole maintenance exception to protected audit relations.
    # Physical stock counts are preserved as the new opening snapshot.
    purge_movements()
    BonCommande.objects.all().delete()
    DonneeVente.objects.all().delete()

class Command(BaseCommand):
    help = 'Simuler une purge de l’historique des transactions ; les stocks physiques restent inchangés.'
    def add_arguments(self, parser):
        parser.add_argument('--execute', action='store_true')
        parser.add_argument('--confirm')
        parser.add_argument('--backup')
    def handle(self, *args, **options):
        self.stdout.write(f'Mouvements: {MouvementStock.objects.count()}, achats: {BonCommande.objects.count()}, ventes: {DonneeVente.objects.count()}')
        if not options['execute']:
            self.stdout.write('Simulation uniquement. Aucune donnée supprimée.'); return
        if options['confirm'] != 'DELETE-TRANSACTIONS' or not options['backup']:
            raise CommandError('Une confirmation DELETE-TRANSACTIONS et un chemin --backup sont requis.')
        if connection.vendor != 'sqlite' or connection.settings_dict['NAME'] == ':memory:':
            raise CommandError('Cette commande de maintenance est réservée à un fichier SQLite local.')
        backup = Path(options['backup']).resolve()
        if backup.exists(): raise CommandError('La sauvegarde existe déjà ; choisissez un nouveau chemin.')
        source = Path(connection.settings_dict['NAME']).resolve()
        if backup == source: raise CommandError('La sauvegarde doit être distincte de la base source.')
        try:
            with sqlite3.connect(source.as_uri() + '?mode=ro', uri=True) as src, sqlite3.connect(backup) as dst:
                src.backup(dst)
            purge_transaction_data()
        except Exception as error:
            raise CommandError(f'Purge annulée : {error}') from error
        self.stdout.write(self.style.SUCCESS('Historique supprimé ; stocks physiques conservés.'))
