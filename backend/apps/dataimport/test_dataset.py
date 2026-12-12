"""Le jeu de données de test est cohérent : tout est revérifié à partir du classeur écrit, sans la simulation."""
import tempfile
from collections import Counter, defaultdict
from datetime import date, timedelta
from decimal import Decimal
from io import StringIO
from pathlib import Path

from django.core.management import call_command
from django.test import SimpleTestCase, TestCase
from openpyxl import load_workbook

from apps.accounts.models import User
from apps.accounts.serializers import VALID_ROLES
from apps.commandes.models import BonCommande, DonneeVente, Remboursement
from apps.stock.models import MouvementStock

from . import format as workbook_format
from .format import README_SHEET, REQUIRED, SHEETS, TEST_USERS
from .sample.simulation import Simulation
from .sample.writer import write_invalid_files, write_workbook

REFERENCE = date(2026, 12, 12)


def read(path):
    book = load_workbook(path, read_only=True, data_only=True)
    sheets = {}
    for name in book.sheetnames:
        if name == README_SHEET:
            continue
        values = list(book[name].iter_rows(values_only=True))
        sheets[name] = [dict(zip(values[0], row)) for row in values[1:]]
    book.close()
    return sheets


def dec(value):
    return Decimal(str(value or 0))


def replay(sheets):
    """Rejoue le stock dans l'ordre annoncé par LISEZMOI. Renvoie (stock final, stock aux inventaires, anomalies)."""
    events = []
    for index, row in enumerate(sheets['Produits']):
        events.append((row['date_creation'], 0, index, 'IN', row['sku'], None, dec(row['stock_initial'])))
    delivered = {r['numero']: r['livraison_actuelle'] for r in sheets['Achats'] if r['statut'] == 'Livré'}
    for index, row in enumerate(sheets['Lignes_achat']):
        if row['achat'] in delivered:
            events.append((delivered[row['achat']], 1, index, 'IN', row['produit'], row['variante'], dec(row['quantite'])))
    for index, row in enumerate(sheets['Mouvements']):
        events.append((row['date'], 2, index, row['type'], row['produit'], row['variante'], dec(row['quantite'])))
    sold = {r['numero']: r['date'] for r in sheets['Ventes'] if r['statut'] == 'Livré'}
    for index, row in enumerate(sheets['Lignes_vente']):
        if row['vente'] in sold:
            events.append((sold[row['vente']], 3, index, 'OUT', row['produit'], row['variante'], dec(row['quantite'])))
    events.sort(key=lambda event: event[:3])
    inventories = sorted(sheets['Inventaires'], key=lambda row: row['date'])
    stock, variants, snapshots, problems = defaultdict(Decimal), defaultdict(Decimal), {}, []
    for when, _, _, kind, sku, variant, quantity in events + [(None,) * 7]:
        while inventories and (when is None or inventories[0]['date'] <= when):
            snapshots[inventories.pop(0)['reference']] = (dict(stock), dict(variants))
        if when is None:
            break
        if kind == 'ALLOCATION':
            variants[sku, variant] += quantity
        else:
            delta = -quantity if kind in ('OUT', 'SCRAP') else quantity
            stock[sku] += delta
            if variant:
                variants[sku, variant] += delta
        unallocated = stock[sku] - sum(q for (p, _), q in variants.items() if p == sku)
        if stock[sku] < 0 or variants.get((sku, variant), 0) < 0 or unallocated < 0:
            problems.append((when, kind, sku, variant, stock[sku], unallocated))
    return stock, snapshots, problems


class DatasetTests(SimpleTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.folder = tempfile.TemporaryDirectory()
        cls.path = Path(cls.folder.name) / 'jeu.xlsx'
        write_workbook(cls.path, Simulation('normal', REFERENCE, 1234).run())
        cls.sheets = read(cls.path)
        cls.products = {row['sku']: row for row in cls.sheets['Produits']}
        cls.final_stock, cls.snapshots, cls.problems = replay(cls.sheets)

    @classmethod
    def tearDownClass(cls):
        cls.folder.cleanup()
        super().tearDownClass()

    def keys(self, sheet, column):
        return {row[column] for row in self.sheets[sheet]}

    def test_sheets_columns_and_required_values(self):
        book = load_workbook(self.path, read_only=True)
        self.assertEqual(book.sheetnames, [README_SHEET, *SHEETS])
        for name, columns in SHEETS.items():
            self.assertEqual(tuple(next(book[name].iter_rows(values_only=True))), columns, name)
            for number, row in enumerate(self.sheets[name], start=2):
                missing = [c for c in REQUIRED[name] if row[c] is None or row[c] == '']
                self.assertEqual(missing, [], f'{name} ligne {number}')
        book.close()

    def test_volumes(self):
        self.assertTrue(8 <= len(self.sheets['Categories']) <= 12)
        self.assertEqual(len(self.sheets['Fournisseurs']), 15)
        self.assertEqual(len(self.products), 150)
        dates = [row['date'] for row in self.sheets['Ventes']]
        self.assertGreater((max(dates) - min(dates)).days, 530)
        self.assertLess(max(dates).date(), REFERENCE)

    def test_keys_are_unique(self):
        for sheet, column in (('Categories', 'nom'), ('Fournisseurs', 'nom'), ('Produits', 'sku'),
                              ('Produits', 'nom'), ('Lots', 'reference'), ('Achats', 'numero'),
                              ('Ventes', 'numero'), ('Mouvements', 'reference'),
                              ('Remboursements', 'reference'), ('Inventaires', 'reference')):
            repeated = [key for key, count in Counter(r[column].lower() for r in self.sheets[sheet]).items() if count > 1]
            self.assertEqual(repeated, [], f'{sheet}.{column}')

    def test_references_resolve(self):
        suppliers, categories = self.keys('Fournisseurs', 'nom'), self.keys('Categories', 'nom')
        for row in self.products.values():
            self.assertIn(row['categorie'], categories)
            self.assertIn(row['fournisseur'], suppliers)
            for name in (row['autres_fournisseurs'] or '').split(';'):
                self.assertTrue(not name or name in suppliers)
        variants = {(r['produit'], r['designation']) for r in self.sheets['Variantes']}
        for sheet in ('Variantes', 'Lots', 'Seuils', 'Lignes_achat', 'Lignes_vente', 'Mouvements', 'Lignes_inventaire'):
            for row in self.sheets[sheet]:
                self.assertIn(row['produit'], self.products, sheet)
                if row.get('variante'):
                    self.assertIn((row['produit'], row['variante']), variants, sheet)
        for sheet, column, target, key in (
                ('Lignes_achat', 'achat', 'Achats', 'numero'), ('Lignes_vente', 'vente', 'Ventes', 'numero'),
                ('Achats', 'fournisseur', 'Fournisseurs', 'nom'), ('Lignes_inventaire', 'inventaire', 'Inventaires', 'reference')):
            self.assertLessEqual(self.keys(sheet, column), self.keys(target, key), sheet)
        self.assertLessEqual({r['lot'] for r in self.sheets['Mouvements'] if r['lot']}, self.keys('Lots', 'reference'))

    def test_stock_is_initial_plus_movements_and_never_negative(self):
        self.assertEqual(self.problems[:5], [])
        for sku, row in self.products.items():
            self.assertEqual(self.final_stock[sku], dec(row['stock_final_attendu']), sku)

    def test_inventory_theoretical_quantities_match_the_stock(self):
        for row in self.sheets['Lignes_inventaire']:
            stock, variants = self.snapshots[row['inventaire']]
            expected = (variants.get((row['produit'], row['variante']), 0) if row['variante']
                        else stock.get(row['produit'], 0))
            self.assertEqual(dec(row['quantite_theorique']), expected, row)

    def test_totals_payments_and_refunds(self):
        payments, refunds = defaultdict(Decimal), defaultdict(Decimal)
        for row in self.sheets['Paiements']:
            payments[row['document_type'], row['document']] += dec(row['montant'])
        for row in self.sheets['Remboursements']:
            refunds[row['document']] += dec(row['montant'])
        for documents, lines, link, kind in (('Ventes', 'Lignes_vente', 'vente', 'Vente'),
                                             ('Achats', 'Lignes_achat', 'achat', 'Achat')):
            totals = defaultdict(Decimal)
            for row in self.sheets[lines]:
                gross = dec(row['quantite']) * dec(row['prix_unitaire'])
                self.assertLessEqual(dec(row.get('remise')), gross)
                totals[row[link]] += gross - dec(row.get('remise'))
            for row in self.sheets[documents]:
                numero = row['numero']
                self.assertIn(numero, totals, 'document sans ligne')
                self.assertEqual(dec(row['montant_total']), totals[numero], numero)
                self.assertLessEqual(dec(row['montant_paye']), totals[numero], numero)
                self.assertEqual(payments[kind, numero], dec(row['montant_paye']), numero)
                self.assertLessEqual(refunds[numero], totals[numero], numero)
        for row in self.sheets['Remboursements']:
            expected = dec(row['montant']) if row['statut_reglement'] == 'Réglé' else 0
            self.assertEqual(payments['Remboursement', row['reference']], expected, row['reference'])

    def test_line_keys_match_the_sale_line_constraint(self):
        keys = Counter((r['vente'], r['produit'], r['variante']) for r in self.sheets['Lignes_vente'])
        self.assertEqual([key for key, count in keys.items() if count > 1], [])

    def test_edge_cases_are_present(self):
        by_name = {row['nom']: row for row in self.products.values()}
        stock = self.final_stock
        rupture, low = by_name['Test limite - rupture de stock'], by_name['Test limite - sous le seuil']
        over, still = by_name['Test limite - surstock'], by_name['Test limite - aucun mouvement']
        short = by_name['Test limite - historique court']
        self.assertEqual(stock[rupture['sku']], 0)
        self.assertTrue(0 < stock[low['sku']] < low['seuil'])
        self.assertGreater(stock[over['sku']], 3 * over['seuil'])
        self.assertEqual(still['stock_initial'], 0)
        for sheet in ('Lignes_vente', 'Lignes_achat', 'Mouvements'):
            self.assertNotIn(still['sku'], self.keys(sheet, 'produit'))
        self.assertGreaterEqual(short['date_creation'].date(), REFERENCE - timedelta(days=10))
        # Un fournisseur actif sans aucun produit, distinct du fournisseur inactif.
        used = set()
        for row in self.products.values():
            used.add(row['fournisseur'])
            used.update((row['autres_fournisseurs'] or '').split(';'))
        unused = [row['nom'] for row in self.sheets['Fournisseurs'] if row['nom'] not in used and row['actif'] == 'oui']
        self.assertEqual(len(unused), 1, unused)
        self.assertIn('Câble USB-C 1 m', by_name)
        self.assertIn('Câble USB-C 1m', by_name)
        self.assertTrue(any(len(name) > 120 for name in by_name))
        self.assertTrue(any(row['prix'] == 0 for row in self.products.values()))
        self.assertTrue(any(isinstance(r['quantite'], float) for r in self.sheets['Lignes_vente']))
        self.assertTrue(any(r['date_expiration'].date() < REFERENCE for r in self.sheets['Lots']))
        self.assertEqual(self.keys('Ventes', 'statut'), {'En attente', 'Livré', 'Annulé'})
        self.assertTrue(any(0 < r['montant_paye'] < r['montant_total'] for r in self.sheets['Ventes']))
        self.assertEqual(self.keys('Remboursements', 'source_type'), {'Vente', 'Achat', 'Retour'})
        self.assertLessEqual({'IN', 'OUT', 'ADJUSTMENT', 'RETURN', 'SCRAP', 'ALLOCATION'},
                             self.keys('Mouvements', 'type'))

    def test_data_is_fictitious_and_has_no_password(self):
        for row in self.sheets['Fournisseurs']:
            self.assertTrue(row['email'].endswith('@example.invalid'))
        for columns in SHEETS.values():
            self.assertFalse([c for c in columns if 'passe' in c or 'password' in c])
        cited = {row['utilisateur'] for rows in self.sheets.values() for row in rows if row.get('utilisateur')}
        self.assertLessEqual(cited, {username for username, _ in TEST_USERS})

    def test_same_seed_and_date_give_the_same_file(self):
        first, second, other = (Path(self.folder.name) / name for name in ('a.xlsx', 'b.xlsx', 'c.xlsx'))
        write_workbook(first, Simulation('small', REFERENCE, 7).run())
        write_workbook(second, Simulation('small', REFERENCE, 7).run())
        write_workbook(other, Simulation('small', REFERENCE, 8).run())
        self.assertEqual(first.read_bytes(), second.read_bytes())
        self.assertNotEqual(first.read_bytes(), other.read_bytes())

    def test_every_size_keeps_a_coherent_stock(self):
        for size, seed, reference in (('small', 1234, REFERENCE), ('small', 99, date(2027, 3, 1)),
                                      ('large', 1234, REFERENCE)):
            with self.subTest(size=size, seed=seed):
                path = Path(self.folder.name) / f'{size}-{seed}.xlsx'
                write_workbook(path, Simulation(size, reference, seed).run())
                sheets = read(path)
                stock, _, problems = replay(sheets)
                self.assertEqual(problems[:5], [])
                self.assertEqual([r['sku'] for r in sheets['Produits'] if stock[r['sku']] != dec(r['stock_final_attendu'])], [])

    def test_invalid_files(self):
        folder = Path(self.folder.name) / 'invalides'
        names = write_invalid_files(folder, Simulation('small', REFERENCE, 1234).run())
        self.assertEqual(len(names), 8)
        self.assertNotIn('Produits', read(folder / 'feuille_manquante.xlsx'))
        self.assertNotIn('sku', read(folder / 'colonne_manquante.xlsx')['Produits'][0])
        self.assertIn('TELEPORT', {r['type'] for r in read(folder / 'type_inconnu.xlsx')['Mouvements']})
        self.assertIn(-5, {r['quantite'] for r in read(folder / 'quantite_negative.xlsx')['Lignes_vente']})
        skus = [r['sku'] for r in read(folder / 'doublon.xlsx')['Produits']]
        self.assertEqual(len(skus), len(set(skus)) + 1)
        with self.assertRaises(Exception):
            load_workbook(folder / 'pas_un_excel.xlsx')


class FormatMatchesModelsTests(SimpleTestCase):
    def test_allowed_values_match_model_choices(self):
        for values, choices in (
                (workbook_format.ORDER_STATUSES, DonneeVente.Status),
                (workbook_format.ORDER_STATUSES, BonCommande.Status),
                (workbook_format.SALE_TYPES, DonneeVente.TypeVente),
                (workbook_format.PAYMENT_METHODS, DonneeVente.PaymentMethod),
                (workbook_format.PAYMENT_METHODS, BonCommande.PaymentMethod),
                (workbook_format.MOVEMENT_TYPES, MouvementStock.TypeMouvement),
                (workbook_format.REFUND_SOURCES, Remboursement.TypeSource),
                (workbook_format.REFUND_STATUSES, Remboursement.StatusReglement)):
            self.assertEqual(set(values), set(choices.values), choices.__name__)
        self.assertLessEqual({role for _, role in TEST_USERS}, set(VALID_ROLES))


class PrepareTestAccountsTests(TestCase):
    def test_creates_accounts_without_usable_password_once(self):
        call_command('preparer_donnees_test', stdout=StringIO())
        output = StringIO()
        call_command('preparer_donnees_test', stdout=output)
        users = User.objects.filter(username__startswith='test_')
        self.assertEqual(users.count(), 4)
        self.assertFalse(any(user.has_usable_password() for user in users))
        self.assertEqual(users.get(username='test_admin').role, 'Administrateur')
        self.assertEqual(output.getvalue().count('inchangé'), 4)
