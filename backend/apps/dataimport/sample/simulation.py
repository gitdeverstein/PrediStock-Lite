"""Simulation jour par jour d'un commerce fictif : produit les lignes de chaque feuille du classeur.

Le stock est tenu au fil de l'eau, dans l'ordre décrit par `LISEZMOI`, et ne devient jamais négatif.
Les quantités et les montants sont des centièmes entiers, pour que les totaux tombent justes.
La graine et la date de référence fixent entièrement le résultat.
"""
import math
import random
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from ..format import LIST_SEPARATOR, SHEETS, TEST_USERS
from .catalogue import CATEGORIES, SEGMENTS, SUPPLIER_NAMES

#: Profondeur de l'historique : 18 mois.
HISTORY_DAYS = 548
INVENTORY_EVERY = 90


@dataclass(frozen=True)
class Size:
    categories: int
    products: int
    sales_per_day: float
    variant_products: int


SIZES = {
    'small': Size(categories=8, products=40, sales_per_day=1.5, variant_products=3),
    'normal': Size(categories=10, products=150, sales_per_day=5.0, variant_products=10),
    'large': Size(categories=12, products=500, sales_per_day=11.0, variant_products=20),
}


def number(cents):
    """Centièmes -> nombre écrit dans le classeur."""
    return cents // 100 if cents % 100 == 0 else round(cents / 100, 2)


def yes_no(value):
    return 'oui' if value else 'non'


class Simulation:
    def __init__(self, size='normal', reference=date(2026, 12, 12), seed=1234, days=HISTORY_DAYS):
        self.size = SIZES[size]
        self.reference = reference
        self.days = days
        self.start = reference - timedelta(days=days)
        self.rng = random.Random(seed)
        self.rows = {name: [] for name in SHEETS}
        self.stock = {}            # sku -> centièmes
        self.variants = {}         # (sku, désignation) -> centièmes
        self.on_order = {}         # sku -> centièmes attendus
        self.deliveries = {}       # jour -> [achat]
        self.returns = {}          # jour -> [(vente, ligne)]
        self.counters = {}
        self.users = [name for name, _ in TEST_USERS]
        self.spike_days = self._spike_days()

    # ── Outils ──────────────────────────────────────────────────
    def ref(self, prefix, width, base=0):
        self.counters[prefix] = self.counters.get(prefix, base) + 1
        return f'{prefix}-{self.counters[prefix]:0{width}d}'

    def at(self, day, hour, minute=0):
        return datetime.combine(self.start + timedelta(days=day), time(hour, minute))

    def add(self, sheet, **values):
        row = {column: values.get(column) for column in SHEETS[sheet]}
        self.rows[sheet].append(row)
        return row

    def move(self, kind, product, quantity, when, *, variant=None, lot=None, reason='', user=None):
        """Mouvement manuel (hors ventes et achats) : écrit la ligne et met le stock à jour."""
        sku = product['sku']
        if kind == 'ALLOCATION':
            self.variants[sku, variant] += quantity
        else:
            delta = -quantity if kind in ('OUT', 'SCRAP') else quantity
            self.stock[sku] += delta
            if variant:
                self.variants[sku, variant] += delta
        self.add('Mouvements', reference=self.ref('MVT', 6), date=when, type=kind, produit=sku, variante=variant,
                 quantite=number(quantity), lot=lot, raison=reason,
                 utilisateur=user or self.rng.choice(self.users[:2]))

    def available(self, product, variant=None):
        if variant:
            return min(self.variants[product['sku'], variant], self.stock[product['sku']])
        allocated = sum(self.variants[product['sku'], name] for name in product['variants'])
        return self.stock[product['sku']] - allocated

    def _spike_days(self):
        """Fêtes de fin d'année et trois semaines de forte demande."""
        days = {d for d in range(self.days)
                if (self.start + timedelta(days=d)).month == 12 and (self.start + timedelta(days=d)).day in range(14, 25)}
        for _ in range(3):
            first = self.rng.randrange(30, self.days - 30)
            days.update(range(first, first + 7))
        return days

    # ── Référentiels ────────────────────────────────────────────
    def build_references(self):
        self.categories = CATEGORIES[:self.size.categories]
        for category in self.categories:
            self.add('Categories', nom=category[0])
        self.suppliers = []
        for index, name in enumerate(SUPPLIER_NAMES, start=1):
            lead = self.rng.randint(3, 15)
            self.suppliers.append({'name': name, 'lead': lead})
            self.add('Fournisseurs', nom=name, email=f'contact{index:02d}@example.invalid',
                     telephone=f'+000 00 000 {index:02d}', adresse=f'{index} rue de l’Exemple, Ville-Test',
                     delai_jours=lead, quantite_min=self.rng.choice((1, 5, 10)),
                     quantite_max=self.rng.choice((500, 1000, 5000)), actif=yes_no(index != len(SUPPLIER_NAMES)))

    def _product(self, category, name, profile='normal', **overrides):
        label, unit, peak, amplitude, perishable = category[:5]
        number_ = len(self.products) + 1
        decimal_quantity = unit in ('Kg', 'L')
        # Prix entier pour les unités fractionnables : quantité × prix reste exact au centime.
        price = self.rng.randrange(5, 400) * 10000 if decimal_quantity else self.rng.randrange(100, 250000, 25)
        supplier = self.rng.choice(self.suppliers[:-1])
        # L'avant-dernier reste sans produit (cas limite). Remplacé après le tirage, pour ne pas
        # décaler le hasard du reste du jeu.
        if supplier is self.suppliers[-2]:
            supplier = self.suppliers[len(self.products) % (len(self.suppliers) - 2)]
        product = {
            'sku': f'SKU-{number_:04d}', 'name': name, 'category': label, 'supplier': supplier, 'unit': unit,
            'peak': peak, 'amplitude': amplitude, 'perishable': perishable, 'price': price,
            'weight': self.rng.paretovariate(1.6), 'trend': self.rng.uniform(-0.3, 0.8),
            'decimal': decimal_quantity, 'created': 0, 'initial': None, 'threshold': None,
            'variants': (), 'profile': profile, 'description': f'Article fictif de la catégorie {label}.',
        }
        product.update(overrides)
        self.products.append(product)
        return product

    def build_products(self):
        self.products = []
        by_label = {category[0]: category for category in self.categories}
        stationery, computing, dry = (by_label[n] for n in ('Papeterie', 'Informatique', 'Alimentation sèche'))
        fresh = by_label['Produits frais']
        # Cas limites, toujours présents.
        self._product(stationery, 'Test limite - rupture de stock', 'rupture', initial=4000)
        self._product(stationery, 'Test limite - sous le seuil', 'low', initial=3000, threshold=5000)
        self._product(computing, 'Test limite - surstock', 'over', initial=500000, threshold=2000)
        self._product(computing, 'Test limite - aucun mouvement', 'still', initial=0, threshold=1000)
        self._product(dry, 'Test limite - historique court', 'short', initial=0, threshold=1000,
                      created=self.days - 8)
        self._product(computing, 'Test limite - échantillon gratuit', price=0)
        self._product(dry, 'Riz parfumé au détail', price=420000)
        self._product(computing, 'Câble USB-C 1 m', price=125050)
        self._product(computing, 'Câble USB-C 1m', price=125075)
        self._product(computing, 'Cable USB-C 1 m (lot)', price=355000)
        self._product(dry, 'Thé aux écorces d’agrumes séchées, mélange « spécialité de l’arrière-pays », '
                           'édition limitée très parfumée — conditionnement hermétique réutilisable de grande '
                           'contenance')
        self._product(fresh, 'Yaourt à la vanille (lots périmés)', 'expired')
        # Articles courants, répartis sur les catégories.
        pools = []
        for category in self.categories:
            combos = [f'{item} {suffix}' for item in category[5] for suffix in category[6]]
            self.rng.shuffle(combos)
            pools.append((category, combos))
        index = 0
        while len(self.products) < self.size.products:
            category, combos = pools[index % len(pools)]
            turn = index // len(pools)
            name = combos[turn % len(combos)]
            if turn >= len(combos):
                name = f'{name} (série {turn // len(combos) + 1})'
            self._product(category, name)
            index += 1
        textile = [p for p in self.products if p['profile'] == 'normal' and not p['decimal'] and p['price']]
        for product in self.rng.sample(textile, self.size.variant_products):
            product['variants'] = ('Modèle A', 'Modèle B')
        self.picks = [p for p in self.products if p['profile'] in ('normal', 'rupture', 'over', 'expired')]
        self._set_demand()

    def _set_demand(self):
        """Demande quotidienne attendue par produit : sert à fixer stock initial, seuil et commandes."""
        total = sum(p['weight'] for p in self.picks)
        lines_per_day = self.size.sales_per_day * 2.2
        for product in self.products:
            mean = 225 if product['decimal'] else 300
            share = product['weight'] / total if product in self.picks else 0
            product['demand'] = lines_per_day * share * mean
            if product['initial'] is None:
                product['initial'] = max(2000, round(product['demand'] * 45 / 100) * 100)
            if product['threshold'] is None:
                product['threshold'] = max(500, round(product['demand'] * (product['supplier']['lead'] + 8) / 100) * 100)

    def open_stock(self):
        rng = self.rng
        for product in self.products:
            sku = product['sku']
            self.stock[sku] = product['initial']
            self.on_order[sku] = 0
            for name in product['variants']:
                self.variants[sku, name] = 0
                self.add('Variantes', produit=sku, designation=name)
            when = self.at(product['created'], 6)
            self.add('Seuils', produit=sku, date=when, ancien_seuil=0, nouveau_seuil=product['threshold'] // 100,
                     raison='Création de produit', utilisateur=self.users[0])
            product['final_threshold'] = product['threshold']
            if product['profile'] == 'normal' and rng.random() < 0.15:
                new = max(500, round(product['threshold'] * rng.choice((0.8, 1.25, 1.5)) / 100) * 100)
                self.add('Seuils', produit=sku, date=self.at(rng.randrange(60, self.days - 30), 9),
                         ancien_seuil=product['threshold'] // 100, nouveau_seuil=new // 100,
                         raison='Révision saisonnière', utilisateur=self.users[1])
                product['final_threshold'] = new
            if product['perishable'] and product['initial']:
                expiry = self.start + timedelta(days=rng.randint(90, 250))
                self.add('Lots', reference=self.ref('LOT', 4), produit=sku, quantite=product['initial'] // 100,
                         date_expiration=expiry, date_creation=when)
        for product in self.products:
            if product['variants']:
                self._allocate(product, self.at(0, 12))

    def _allocate(self, product, when):
        free = self.available(product)
        share = int(free * 0.4 / 100) * 100
        if share <= 0:
            return
        for name in product['variants']:
            self.move('ALLOCATION', product, share, when, variant=name, reason='Répartition entre modèles')

    # ── Achats ──────────────────────────────────────────────────
    def order(self, day, supplier, wanted, *, status=None, lead=None):
        """Bon de commande passé à `day` pour [(produit, quantité)], livré après le délai du fournisseur."""
        rng = self.rng
        lead = lead if lead is not None else max(1, supplier['lead'] + rng.randint(-2, 3))
        arrival = day + lead
        if status is None:
            status = 'Annulé' if rng.random() < 0.04 else ('En attente' if arrival >= self.days else 'Livré')
        numero = self.ref('BC', 5, base=90000)
        total, lines = 0, []
        for product, quantity in wanted:
            price = round(product['price'] * 0.65 / 100) * 100
            total += quantity // 100 * price + (quantity % 100) * price // 100
            self.add('Lignes_achat', achat=numero, produit=product['sku'], quantite=number(quantity),
                     prix_unitaire=number(price))
            lines.append((product, quantity))
        paid = self._purchase_paid(status, total)
        method = rng.choice(('Virement', 'Chèque', 'Espèces', 'Orange Money'))
        user = self.users[1]
        ordered = self.at(day, 9, rng.randrange(60))
        planned = self.at(day + supplier['lead'], 8)
        delivered = self.at(arrival, 8) if status == 'Livré' else None
        self.add('Achats', numero=numero, fournisseur=supplier['name'], utilisateur=user, statut=status,
                 mode_paiement=method, date_commande=ordered, livraison_prevue=planned,
                 livraison_actuelle=delivered, montant_total=number(total), montant_paye=number(paid))
        if paid:
            self.add('Paiements', document_type='Achat', document=numero, date=ordered, montant=number(paid),
                     mode_paiement=method)
        if status == 'Annulé' and paid:
            self.refund(day, 'Achat', numero, paid, 'Achat annulé après paiement', method)
        if status == 'Livré':
            self.deliveries.setdefault(arrival, []).append(lines)
        if status != 'Annulé':
            for product, quantity in lines:
                self.on_order[product['sku']] += quantity

    def _purchase_paid(self, status, total):
        draw = self.rng.random()
        if status == 'Livré':
            if draw < 0.8:
                return total
            return total // 200 * 100 if draw < 0.95 else 0
        if status == 'Annulé':
            return total // 300 * 100 if draw < 0.5 else 0
        return 0

    def receive(self, day):
        for lines in self.deliveries.pop(day, ()):
            for product, quantity in lines:
                sku = product['sku']
                self.stock[sku] += quantity
                self.on_order[sku] -= quantity
                if product['perishable']:
                    shelf = 25 if product['profile'] == 'expired' else self.rng.randint(45, 240)
                    self.add('Lots', reference=self.ref('LOT', 4), produit=sku, quantite=max(1, quantity // 100),
                             date_expiration=self.start + timedelta(days=day + shelf), date_creation=self.at(day, 8))
                if product['variants']:
                    self._allocate(product, self.at(day, 12))

    def reorder(self, day):
        for index, supplier in enumerate(self.suppliers):
            if day % 7 != index % 7:
                continue
            wanted = []
            for product in self.picks:
                sku = product['sku']
                if product['supplier'] is not supplier or product['profile'] not in ('normal', 'expired'):
                    continue
                if self.stock[sku] + self.on_order[sku] < product['threshold']:
                    quantity = max(2000, round(product['demand'] * 45 / 100) * 100)
                    wanted.append((product, quantity))
            if wanted:
                self.order(day, supplier, wanted)

    # ── Ventes ──────────────────────────────────────────────────
    def season(self, product, day):
        month = (self.start + timedelta(days=day)).month
        wave = 1 + product['amplitude'] * math.cos(2 * math.pi * (month - product['peak']) / 12)
        return wave * max(0.2, 1 + product['trend'] * day / self.days)

    def sales_of_day(self, day):
        rate = self.size.sales_per_day * (0.55 if (self.start + timedelta(days=day)).weekday() >= 5 else 1.15)
        rate *= 2.3 if day in self.spike_days else 1
        count = max(0, round(self.rng.gauss(rate, math.sqrt(rate))))
        if not count:
            return
        weights = [p['weight'] * self.season(p, day) for p in self.picks]
        for minute in sorted(self.rng.sample(range(240), min(count, 240))):
            chosen = []
            for product in self.rng.choices(self.picks, weights=weights, k=self.rng.choice((1, 1, 2, 2, 3, 4))):
                if product not in chosen:
                    chosen.append(product)
            self.sale(day, self.at(day, 14) + timedelta(minutes=minute), [(p, None) for p in chosen])

    def sale(self, day, when, wanted, *, status=None):
        """Vente de [(produit, quantité ou None)] ; les lignes sans stock sont écartées."""
        rng = self.rng
        if status is None:
            draw = rng.random()
            recent = day >= self.days - 10
            status = 'En attente' if recent and draw < 0.25 else ('Annulé' if rng.random() < 0.03 else 'Livré')
        lines = []
        for product, quantity in wanted:
            variant = None
            if product['variants']:
                variant = max(product['variants'], key=lambda n: (self.available(product, n), rng.random()))
            if quantity is None:
                quantity = rng.randrange(1, 18) * 25 if product['decimal'] else rng.choice((1, 1, 2, 2, 3, 4, 8)) * 100
            quantity = min(quantity, self.available(product, variant))
            if quantity <= 0:
                continue
            price = product['price']
            gross = quantity * price // 100
            discount = gross // 2000 * 100 if rng.random() < 0.08 else 0
            lines.append({'product': product, 'variant': variant, 'quantity': quantity, 'price': price,
                          'discount': discount, 'total': gross - discount})
        if not lines:
            return None
        numero = self.ref('VT-T', 6)
        total = sum(line['total'] for line in lines)
        kind = 'Crédit' if rng.random() < 0.15 else 'Normal'
        method = rng.choice(('Espèces', 'Espèces', 'Orange Money', 'YAS', 'Airtel Money', 'Virement', 'Chèque'))
        paid = self._sale_paid(status, kind, total)
        for line in lines:
            self.add('Lignes_vente', vente=numero, produit=line['product']['sku'], variante=line['variant'],
                     quantite=number(line['quantity']), prix_unitaire=number(line['price']),
                     remise=number(line['discount']))
            if status == 'Livré':
                sku = line['product']['sku']
                self.stock[sku] -= line['quantity']
                if line['variant']:
                    self.variants[sku, line['variant']] -= line['quantity']
        self.add('Ventes', numero=numero, date=when, utilisateur=rng.choice((self.users[1], self.users[3])),
                 statut=status, type_vente=kind, mode_paiement=method, segment_clientele=rng.choice(SEGMENTS),
                 delai_paiement=when + timedelta(days=30) if kind == 'Crédit' else None,
                 montant_total=number(total), montant_paye=number(paid))
        if paid:
            self.add('Paiements', document_type='Vente', document=numero, date=when, montant=number(paid),
                     mode_paiement=method)
        if status == 'Annulé' and paid:
            self.refund(day, 'Vente', numero, paid, 'Vente annulée après paiement', method)
        self._maybe_return(day, numero, status, paid == total, lines, method)
        return numero

    def _sale_paid(self, status, kind, total):
        draw = self.rng.random()
        if status == 'Annulé':
            return total if draw < 0.5 else 0
        if status == 'En attente':
            return total // 300 * 100 if draw < 0.3 else 0
        if kind == 'Normal' or draw < 0.2:
            return total
        return total // 200 * 100 if draw < 0.7 else 0

    def _maybe_return(self, day, numero, status, fully_paid, lines, method):
        line = lines[0]
        product = line['product']
        eligible = (status == 'Livré' and fully_paid and not line['variant'] and not line['discount']
                    and product['profile'] == 'normal' and line['quantity'] >= 100 and line['price'])
        if eligible and day + 3 < self.days and self.rng.random() < 0.02:
            self.returns.setdefault(day + 3, []).append((numero, line, method))

    def refund(self, day, source, document, amount, reason, method, *, product=None, quantity=None):
        reference = self.ref('RB', 5)
        status = 'Réglé' if self.rng.random() < 0.7 else 'Non réglé'
        when = self.at(day, 18, 30)
        self.add('Remboursements', reference=reference, date=when, source_type=source, document=document,
                 produit=product, quantite=number(quantity) if quantity else None, montant=number(amount),
                 raison=reason, statut_reglement=status)
        if status == 'Réglé':
            self.add('Paiements', document_type='Remboursement', document=reference, date=when,
                     montant=number(amount), mode_paiement=method)

    def process_returns(self, day):
        for numero, line, method in self.returns.pop(day, ()):
            product = line['product']
            self.move('RETURN', product, 100, self.at(day, 12, 30), reason=f'Retour client {numero}')
            self.refund(day, 'Retour', numero, line['price'], 'Retour client', method,
                        product=product['sku'], quantity=100)

    # ── Mouvements manuels et inventaires ───────────────────────
    def manual_movement(self, day):
        rng = self.rng
        if rng.random() > 0.12 * self.size.sales_per_day:
            return
        product = rng.choice([p for p in self.picks if p['profile'] == 'normal' and not p['variants']])
        kind = rng.choice(('SCRAP', 'ADJUSTMENT', 'ADJUSTMENT', 'IN', 'OUT'))
        free = self.available(product)
        quantity = rng.randrange(1, 4) * 100
        if kind == 'ADJUSTMENT' and rng.random() < 0.5:
            quantity = -quantity
        if (kind in ('SCRAP', 'OUT') and quantity > free) or (kind == 'ADJUSTMENT' and free + quantity < 0):
            return
        reason = {'SCRAP': 'Article abîmé', 'ADJUSTMENT': 'Correction de comptage',
                  'IN': 'Échantillons reçus', 'OUT': 'Consommation interne'}[kind]
        self.move(kind, product, quantity, self.at(day, 12, rng.randrange(30)), reason=reason)

    def scrap_expired(self, day):
        """Rebut ponctuel d'un lot périmé, relié à son lot."""
        if day % 120 != 100:
            return
        today = self.start + timedelta(days=day)
        expired = [row for row in self.rows['Lots'] if row['date_expiration'] < today]
        if not expired:
            return
        lot = self.rng.choice(expired)
        product = next(p for p in self.products if p['sku'] == lot['produit'])
        if not product['variants'] and self.available(product) >= 100:
            self.move('SCRAP', product, 100, self.at(day, 12, 45), lot=lot['reference'], reason='Lot périmé')

    def inventory(self, day):
        last = day == self.days - 3
        if not last and (day == 0 or day % INVENTORY_EVERY):
            return
        reference = self.ref('INV', 3)
        closed = not last
        self.add('Inventaires', reference=reference, date=self.at(day, 7), utilisateur=self.users[1],
                 description='Inventaire en cours' if last else 'Inventaire trimestriel', cloture=yes_no(closed))
        plain = [p for p in self.picks if p['profile'] == 'normal' and not p['variants']]
        for product in self.rng.sample(plain, min(20, len(plain))):
            theory = self.stock[product['sku']]
            gap = self.rng.choice((-200, -100, 100)) if self.rng.random() < 0.3 else 0
            gap = max(gap, -theory)
            self.add('Lignes_inventaire', inventaire=reference, produit=product['sku'],
                     quantite_theorique=number(theory), quantite_physique=number(theory + gap))
            if closed and gap:
                self.move('ADJUSTMENT', product, gap, self.at(day, 7, 30),
                          reason=f'Redressement inventaire {reference}', user=self.users[1])
        if last:
            product = next(p for p in self.products if p['variants'])
            name = product['variants'][0]
            theory = self.variants[product['sku'], name]
            self.add('Lignes_inventaire', inventaire=reference, produit=product['sku'], variante=name,
                     quantite_theorique=number(theory), quantite_physique=number(theory))

    # ── Cas limites datés ───────────────────────────────────────
    def edge_events(self, day):
        rupture, low, short = (next(p for p in self.products if p['profile'] == name)
                               for name in ('rupture', 'low', 'short'))
        if day == self.days - 30:
            self.sale(day, self.at(day, 18), [(low, 1200)], status='Livré')
        if day == self.days - 7:
            self.order(day, short['supplier'], [(short, 2000)], status='Livré', lead=2)
        if day in (self.days - 3, self.days - 1):
            self.sale(day, self.at(day, 18, 5), [(short, 200)], status='Livré')
        if day == self.days - 1:
            while self.stock[rupture['sku']]:
                self.sale(day, self.at(day, 18, 10), [(rupture, self.stock[rupture['sku']])], status='Livré')
        # Deux ventes forcées : une en attente et une annulée existent quelle que soit la graine.
        if day in (self.days - 2, self.days - 20):
            status = 'En attente' if day == self.days - 2 else 'Annulé'
            self.sale(day, self.at(day, 18, 15), [(self.products[5], 100)], status=status)

    # ── Exécution ───────────────────────────────────────────────
    def run(self):
        self.build_references()
        self.build_products()
        self.open_stock()
        for day in range(self.days):
            self.inventory(day)
            self.receive(day)
            self.reorder(day)
            self.manual_movement(day)
            self.scrap_expired(day)
            self.process_returns(day)
            self.sales_of_day(day)
            self.edge_events(day)
        self.close_products()
        return self.rows

    def close_products(self):
        for product in self.products:
            others = []
            if product['profile'] == 'normal' and self.rng.random() < 0.1:
                other = self.rng.choice([s for s in self.suppliers if s is not product['supplier']])
                others = [] if other is self.suppliers[-2] else [other['name']]
            self.add('Produits', sku=product['sku'], nom=product['name'], categorie=product['category'],
                     fournisseur=product['supplier']['name'], autres_fournisseurs=LIST_SEPARATOR.join(others) or None,
                     description=product['description'], prix=number(product['price']),
                     seuil=product['final_threshold'] // 100, stock_initial=number(product['initial']),
                     stock_final_attendu=number(self.stock[product['sku']]), unite=product['unit'],
                     perissable=yes_no(product['perishable']), actif='oui',
                     date_creation=self.at(product['created'], 6))
        for sheet in ('Mouvements', 'Seuils', 'Remboursements', 'Paiements'):
            self.rows[sheet].sort(key=lambda row: row['date'])
