"""Ordre chronologique des effets sur le stock, et vérification qu'il ne devient jamais négatif.

La même liste d'événements sert à la validation et à l'insertion : ce qui est vérifié est ce qui est écrit.
"""
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal

from .format import SIGNED_MOVEMENT_TYPES
from .reading import Issue

#: À date et heure égales : stock initial, achats, mouvements, ventes (annoncé dans LISEZMOI).
INITIAL, PURCHASE, MOVEMENT, SALE = range(4)


def key(value):
    """Clé de rapprochement des noms et références : sans distinction de casse."""
    return value.casefold() if value else ''


@dataclass(frozen=True)
class Event:
    when: datetime
    rank: int
    order: int
    kind: str
    sku: str
    variant: str
    quantity: Decimal
    sheet: str
    record: dict
    document: dict | None = None


def build_events(data):
    events = []

    def add(rank, sheet, record, when, kind, quantity, document=None):
        sku = record['sku'] if sheet == 'Produits' else record['produit']
        events.append(Event(when, rank, record['_row'], kind, key(sku), key(record.get('variante')),
                            quantity, sheet, record, document))

    for product in data['Produits']:
        if product['stock_initial']:
            add(INITIAL, 'Produits', product, product['date_creation'], 'IN', product['stock_initial'])
    purchases = {key(r['numero']): r for r in data['Achats'] if r['statut'] == 'Livré'}
    for line in data['Lignes_achat']:
        document = purchases.get(key(line['achat']))
        if document:
            add(PURCHASE, 'Lignes_achat', line, document['livraison_actuelle'], 'IN', line['quantite'], document)
    for movement in data['Mouvements']:
        add(MOVEMENT, 'Mouvements', movement, movement['date'], movement['type'], movement['quantite'])
    sales = {key(r['numero']): r for r in data['Ventes'] if r['statut'] == 'Livré'}
    for line in data['Lignes_vente']:
        document = sales.get(key(line['vente']))
        if document:
            add(SALE, 'Lignes_vente', line, document['date'], 'OUT', line['quantite'], document)
    events.sort(key=lambda event: (event.when, event.rank, event.order))
    return events


def replay(events):
    """Applique les règles de `stock.services.apply_movement`. Renvoie (stock final, erreurs).

    Après une première erreur, les événements suivants du même produit sont ignorés : ils en découlent.
    """
    stock, variants, allocated = defaultdict(Decimal), defaultdict(Decimal), defaultdict(Decimal)
    broken, issues = set(), []
    for event in events:
        sku, variant = event.sku, event.variant
        if sku in broken:
            continue
        quantity = event.quantity
        problem = None
        if quantity < 0 and event.kind not in SIGNED_MOVEMENT_TYPES:
            problem = 'La quantité doit être positive pour ce type de mouvement.'
        elif event.kind == 'ALLOCATION':
            if not variant:
                problem = 'Une allocation nécessite une variante.'
            elif quantity > 0 and stock[sku] - allocated[sku] < quantity:
                problem = 'Stock non alloué insuffisant à cette date.'
            elif variants[sku, variant] + quantity < 0:
                problem = 'Stock de la variante insuffisant à cette date.'
            else:
                variants[sku, variant] += quantity
                allocated[sku] += quantity
        else:
            delta = -quantity if event.kind in ('OUT', 'SCRAP') else quantity
            free = stock[sku] - (0 if variant else allocated[sku])
            if delta < 0 and free < -delta:
                problem = f'Stock insuffisant à cette date : {max(free, 0)} disponible pour {-delta} demandé.'
            elif variant and variants[sku, variant] + delta < 0:
                problem = 'Stock de la variante insuffisant à cette date.'
            else:
                stock[sku] += delta
                if variant:
                    variants[sku, variant] += delta
                    allocated[sku] += delta
        if problem:
            broken.add(sku)
            issues.append(Issue(event.sheet, event.record['_row'],
                                'stock_initial' if event.rank == INITIAL else 'quantite', problem))
    return stock, issues
