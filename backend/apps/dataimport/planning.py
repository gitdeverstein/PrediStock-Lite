"""Que faire de chaque ligne : tout insérer (`replace`) ou seulement ce qui est nouveau (`append`).

Règle d'`append` : un élément déjà présent n'est jamais modifié, et tout document ou mouvement qui touche
un produit déjà présent est ignoré en entier. Le stock existant ne peut donc pas être compté deux fois.
"""
from dataclasses import dataclass, field

from django.utils import timezone

from apps.catalogue.models import Category, Product, Supplier
from apps.commandes.models import BonCommande, DonneeVente, Remboursement
from apps.stock.models import HistoriqueInventaire

from .reading import Issue
from .stock import build_events, key, replay
from .validation import DOCUMENT_SHEETS

LABELS = {
    'Categories': 'Catégories', 'Fournisseurs': 'Fournisseurs', 'Produits': 'Produits', 'Variantes': 'Variantes',
    'Lots': 'Lots', 'Seuils': 'Historique des seuils', 'Achats': 'Achats', 'Lignes_achat': 'Lignes d’achat',
    'Ventes': 'Ventes', 'Lignes_vente': 'Lignes de vente', 'Mouvements': 'Mouvements de stock',
    'Remboursements': 'Remboursements', 'Paiements': 'Paiements', 'Inventaires': 'Inventaires',
    'Lignes_inventaire': 'Lignes d’inventaire',
}
EXISTS = 'Déjà présent.'
BLOCKED = 'Concerne un produit déjà présent.'
PARENT = 'Rattaché à un élément ignoré.'


@dataclass
class Plan:
    data: dict
    skipped: list = field(default_factory=list)
    issues: list = field(default_factory=list)

    def counts(self):
        """{nom de feuille: nombre} : clés stables, traduites par l'appelant (`LABELS` pour la commande)."""
        return {sheet: len(records) for sheet, records in self.data.items() if records}


def _inventory_identity(when, description):
    return timezone.localtime(when).replace(second=0, microsecond=0), description or ''


def plan_append(data):
    """Compare au contenu actuel de la base. À appeler dans la transaction d'écriture avant d'insérer."""
    categories = {key(name) for name in Category.objects.values_list('name', flat=True)}
    suppliers = {key(name) for name in Supplier.objects.values_list('name', flat=True)}
    skus = {key(sku) for sku in Product.objects.values_list('sku', flat=True)}
    names = {key(name) for name in Product.objects.values_list('name', flat=True)}
    numbers = {
        'Achats': {key(n) for n in BonCommande.objects.values_list('numero_commande', flat=True)},
        'Ventes': {key(n) for n in DonneeVente.objects.values_list('numero_vente', flat=True) if n},
        'Remboursements': {key(n) for n in Remboursement.objects.values_list('numero_transaction', flat=True) if n},
    }
    inventories = {_inventory_identity(when, description)
                   for when, description in HistoriqueInventaire.objects.values_list('date', 'description')}

    plan = Plan({sheet: [] for sheet in data})

    def sort(sheet, label, reason_for):
        """Range chaque ligne : gardée, ou ignorée avec sa raison. Renvoie les identifiants ignorés."""
        ignored = set()
        for record in data[sheet]:
            reason = reason_for(record)
            if reason:
                ignored.add(key(record[label]))
                plan.skipped.append({'sheet': sheet, 'row': record['_row'], 'key': str(record[label]), 'reason': reason})
            else:
                plan.data[sheet].append(record)
        return ignored

    sort('Categories', 'nom', lambda r: EXISTS if key(r['nom']) in categories else None)
    sort('Fournisseurs', 'nom', lambda r: EXISTS if key(r['nom']) in suppliers else None)
    blocked = sort('Produits', 'sku',
                   lambda r: EXISTS if key(r['sku']) in skus or key(r['nom']) in names else None)

    def by_product(record):
        return BLOCKED if key(record['produit']) in blocked else None

    for sheet, label in (('Variantes', 'produit'), ('Lots', 'reference'), ('Seuils', 'produit'),
                         ('Mouvements', 'reference')):
        sort(sheet, label, by_product)

    ignored = {}
    for sheet, lines, link, label in (('Achats', 'Lignes_achat', 'achat', 'numero'),
                                      ('Ventes', 'Lignes_vente', 'vente', 'numero'),
                                      ('Inventaires', 'Lignes_inventaire', 'inventaire', 'reference')):
        touched = {key(line[link]) for line in data[lines] if key(line['produit']) in blocked}

        def reason(record, sheet=sheet, label=label, touched=touched):
            exists = (_inventory_identity(record['date'], record['description']) in inventories
                      if sheet == 'Inventaires' else key(record[label]) in numbers[sheet])
            if exists:
                return EXISTS
            return BLOCKED if key(record[label]) in touched else None

        ignored[sheet] = sort(sheet, label, reason)
        sort(lines, link, lambda r, link=link, sheet=sheet: PARENT if key(r[link]) in ignored[sheet] else None)

    def refund_reason(record):
        if key(record['reference']) in numbers['Remboursements']:
            return EXISTS
        if record['document'] and key(record['document']) in ignored[DOCUMENT_SHEETS[record['source_type']]]:
            return PARENT
        return BLOCKED if record['produit'] and key(record['produit']) in blocked else None

    ignored['Remboursements'] = sort('Remboursements', 'reference', refund_reason)
    sort('Paiements', 'document',
         lambda r: PARENT if key(r['document']) in ignored[DOCUMENT_SHEETS[r['document_type']]] else None)

    _, issues = replay(build_events(plan.data))
    plan.issues = [Issue(i.sheet, i.row, i.column,
                         f'{i.message} L’ajout ignore des documents liés à des produits déjà présents.')
                   for i in issues]
    return plan
