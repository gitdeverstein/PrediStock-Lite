"""Moteur d'import complet et commande `importer_donnees`, sur un petit classeur écrit à la main."""
import os
import shutil
import sqlite3
import tempfile
import unittest
from datetime import datetime, timedelta
from decimal import Decimal
from io import StringIO
from pathlib import Path
from unittest import mock

from django.apps import apps
from django.core.management import CommandError, call_command
from django.db import connection
from django.test import SimpleTestCase, TransactionTestCase, override_settings
from openpyxl import Workbook

from apps.accounts.models import User
from apps.catalogue.models import Product, ProduitDv, Supplier
from apps.commandes.models import BonCommande, DonneeVente, Remboursement, TransactionPaiement
from apps.core import backup
from apps.core.models import BackupRun, SystemSettings
from apps.notifications.models import Notification
from apps.stock.models import HistoriqueInventaire, MouvementStock

from . import erasure, loading
from .format import SHEETS
from .sample.simulation import Simulation
from .sample.writer import write_invalid_files, write_workbook
from .service import APPEND, REPLACE, ImportRefused, analyze, execute, import_lock


def at(day, hour=9):
    return datetime(2026, 1, day, hour)


def workbook_rows():
    """Deux produits : Stylo 10 + 20 (achat) - 5 (vente) - 1 (rebut) = 24 ; Riz 4,5 en stock."""
    rows = {name: [] for name in SHEETS}

    def add(sheet, **values):
        rows[sheet].append({column: values.get(column) for column in SHEETS[sheet]})

    add('Categories', nom='Papeterie')
    add('Fournisseurs', nom='Fournisseur Fictif', email='f@example.invalid', actif='oui')
    for sku, name, initial, final in (('A-1', 'Stylo', 10, 24), ('A-2', 'Riz', 4.5, 4.5)):
        add('Produits', sku=sku, nom=name, categorie='Papeterie', fournisseur='Fournisseur Fictif', prix=100,
            seuil=5, stock_initial=initial, stock_final_attendu=final, perissable='non', actif='oui',
            date_creation=at(1))
    add('Seuils', produit='A-1', date=at(1), ancien_seuil=0, nouveau_seuil=5, utilisateur='inconnu')
    add('Achats', numero='BC-90001', fournisseur='Fournisseur Fictif', statut='Livré', mode_paiement='Virement',
        date_commande=at(2), livraison_actuelle=at(3), montant_total=1200, montant_paye=1200)
    add('Lignes_achat', achat='BC-90001', produit='A-1', quantite=20, prix_unitaire=60)
    add('Ventes', numero='VT-T1', date=at(4), statut='Livré', type_vente='Normal', mode_paiement='Espèces',
        montant_total=500, montant_paye=500)
    add('Lignes_vente', vente='VT-T1', produit='A-1', quantite=5, prix_unitaire=100)
    add('Ventes', numero='VT-T2', date=at(6), statut='Annulé', type_vente='Normal', mode_paiement='Espèces',
        montant_total=100, montant_paye=100)
    add('Lignes_vente', vente='VT-T2', produit='A-1', quantite=1, prix_unitaire=100)
    add('Mouvements', reference='MVT-1', date=at(5), type='SCRAP', produit='A-1', quantite=1, raison='Abîmé')
    add('Remboursements', reference='RB-1', date=at(6), source_type='Vente', document='VT-T2', montant=100,
        raison='Annulation', statut_reglement='Réglé')
    add('Paiements', document_type='Vente', document='VT-T1', date=at(4), montant=500, mode_paiement='Espèces')
    add('Inventaires', reference='INV-1', date=at(7), description='Janvier', cloture='oui')
    add('Lignes_inventaire', inventaire='INV-1', produit='A-1', quantite_theorique=24, quantite_physique=24)
    return rows


def database_state():
    """Contenu de toutes les tables : deux états égaux sont identiques ligne pour ligne."""
    skipped = ('django_q_', 'django_session', 'sqlite_', 'core_backuprun')
    with connection.cursor() as cursor:
        tables = [t for t in connection.introspection.table_names(cursor) if not t.startswith(skipped)]
        state = {}
        for table in sorted(tables):
            cursor.execute(f'SELECT * FROM "{table}"')
            state[table] = sorted(map(repr, cursor.fetchall()))
    return state


class EngineCase(TransactionTestCase):
    # La sauvegarde préalable exige de ne pas être dans une transaction englobante.
    def setUp(self):
        self.folder = Path(tempfile.mkdtemp(prefix='predistock-import-test-'))
        self.addCleanup(shutil.rmtree, self.folder, ignore_errors=True)
        self.backups = self.folder / 'sauvegardes'
        # Sans cette redirection, un test écrirait dans le vrai dossier de sauvegarde.
        overrides = override_settings(BACKUP_DIR=str(self.backups), DATA_IMPORT_LOCK=str(self.folder / 'verrou'))
        overrides.enable()
        self.addCleanup(overrides.disable)
        self.admin = User.objects.create_user(username='admin', password=None, role='Administrateur')

    def write(self, rows=None, name='jeu.xlsx'):
        path = self.folder / name
        write_workbook(path, rows or workbook_rows())
        return path

    def existing_data(self):
        product = Product.objects.create(name='Ancien article', sku='OLD', price=10, current_stock=7)
        Supplier.objects.create(name='Ancien fournisseur')
        Notification.objects.create(utilisateur=self.admin, message='métier', type_notification='Stock')
        Notification.objects.create(utilisateur=self.admin, message='panne', type_notification='Système')
        SystemSettings.objects.update_or_create(pk=1, defaults={'company_name': 'Société test'})
        return product

    def archives(self):
        return [path.name for path in backup.list_archives(self.backups)]


class ReplaceTests(EngineCase):
    def test_replaces_business_data_and_keeps_accounts_and_settings(self):
        self.existing_data()
        result = execute(self.write(), REPLACE, self.admin)
        self.assertEqual(sorted(Product.objects.values_list('name', flat=True)), ['Riz', 'Stylo'])
        self.assertEqual(Product.objects.get(sku='A-1').current_stock, Decimal('24'))
        self.assertEqual(Product.objects.get(sku='A-2').current_stock, Decimal('4.5'))
        self.assertEqual(Supplier.objects.get().name, 'Fournisseur Fictif')
        self.assertEqual([n.message for n in Notification.objects.all()], ['panne'])
        self.assertTrue(User.objects.filter(username='admin', role='Administrateur').exists())
        self.assertEqual(SystemSettings.objects.get(pk=1).company_name, 'Société test')
        self.assertEqual(result.erased['Produits'], 1)
        self.assertEqual(result.added['Ventes'], 2)

    def test_dates_references_and_refunds(self):
        execute(self.write(), REPLACE, self.admin)
        sale = DonneeVente.objects.get(numero_vente='VT-T1')
        self.assertEqual(sale.date_vente.date().isoformat(), '2026-01-04')
        self.assertEqual(sale.statut_paiement, 'Payé')
        self.assertEqual(sale.utilisateur, self.admin)  # utilisateur absent : la personne qui importe
        self.assertEqual(BonCommande.objects.get().creer_le.date().isoformat(), '2026-01-02')
        self.assertEqual(Remboursement.objects.get().date_remboursement.date().isoformat(), '2026-01-06')
        self.assertEqual(TransactionPaiement.objects.get().donnee_vente, sale)
        self.assertEqual(HistoriqueInventaire.objects.get().date.date().isoformat(), '2026-01-07')
        movement = MouvementStock.objects.get(referrence__startswith='SALE-')
        self.assertEqual((movement.date.isoformat(), movement.timestamp.date().isoformat()),
                         ('2026-01-04', '2026-01-04'))

    def test_saving_an_imported_document_again_does_not_count_the_stock_twice(self):
        execute(self.write(), REPLACE, self.admin)
        movements = MouvementStock.objects.count()
        for document in [*DonneeVente.objects.all(), *BonCommande.objects.all()]:
            document.save()
        self.assertEqual(MouvementStock.objects.count(), movements)
        self.assertEqual(Remboursement.objects.count(), 1)

    def test_backup_is_protected_and_restores_the_previous_data(self):
        self.existing_data()
        result = execute(self.write(), REPLACE, self.admin)
        self.assertEqual(self.archives(), [result.backup_name])
        self.assertTrue(result.backup_name.endswith('-avant-import.zip'))
        self.assertEqual(backup.apply_retention(self.backups, now=datetime.now() + timedelta(days=400)), [])
        restored = self.folder / 'restauree.sqlite3'
        backup.restore_backup(self.backups / result.backup_name, db_path=restored, media_root=self.folder / 'media')
        database = sqlite3.connect(restored)
        try:
            self.assertEqual(database.execute('SELECT name FROM catalogue_product').fetchall(), [('Ancien article',)])
        finally:
            database.close()

    def test_failure_in_the_middle_leaves_the_database_unchanged(self):
        self.existing_data()
        before = database_state()
        real, calls = loading.record_movement, []

        def fail_on_third(**values):
            calls.append(values)
            if len(calls) == 3:
                raise RuntimeError('panne simulée')
            return real(**values)

        with mock.patch.object(loading, 'record_movement', fail_on_third):
            with self.assertRaisesMessage(ImportRefused, 'panne simulée'):
                execute(self.write(), REPLACE, self.admin)
        self.assertEqual(database_state(), before)
        self.assertFalse((self.folder / 'verrou').exists())

    def test_refused_when_backups_are_disabled_or_fail(self):
        self.existing_data()
        path, before = self.write(), database_state()
        with override_settings(BACKUP_DIR=''):
            with self.assertRaisesMessage(ImportRefused, 'désactivées'):
                execute(path, REPLACE, self.admin)
        (self.folder / 'occupe').write_text('un fichier à la place du dossier')
        with override_settings(BACKUP_DIR=str(self.folder / 'occupe')):
            with self.assertRaisesMessage(ImportRefused, 'sauvegarde préalable a échoué'):
                execute(path, REPLACE, self.admin)
        self.assertEqual(database_state(), before)

    def test_only_one_import_at_a_time(self):
        path = self.write()
        with import_lock():
            with self.assertRaisesMessage(ImportRefused, 'déjà en cours'):
                execute(path, REPLACE, self.admin)
        self.assertEqual(Product.objects.count(), 0)

    def test_an_abandoned_lock_expires(self):
        lock = self.folder / 'verrou'
        lock.touch()
        os.utime(lock, (0, 0))
        execute(self.write(), APPEND, self.admin)
        self.assertEqual(Product.objects.count(), 2)

    def test_variants_and_allocation(self):
        rows = workbook_rows()
        rows['Variantes'].append({'produit': 'A-1', 'designation': 'Bleu'})
        rows['Mouvements'].append(dict(rows['Mouvements'][0], reference='MVT-2', type='ALLOCATION',
                                       variante='Bleu', quantite=8, date=at(1, 12), raison='Répartition'))
        execute(self.write(rows), REPLACE, self.admin)
        self.assertEqual(ProduitDv.objects.get().nombre, Decimal('8'))
        self.assertEqual(Product.objects.get(sku='A-1').current_stock, Decimal('24'))

    def test_generated_dataset_imports_and_matches_the_expected_stock(self):
        rows = Simulation('small').run()
        execute(self.write(rows, 'genere.xlsx'), REPLACE, self.admin)
        expected = {r['sku']: Decimal(str(r['stock_final_attendu'])) for r in rows['Produits']}
        self.assertEqual(dict(Product.objects.values_list('sku', 'current_stock')), expected)


class AppendTests(EngineCase):
    def test_keeps_existing_data_and_a_second_run_changes_nothing(self):
        self.existing_data()
        path = self.write()
        first = execute(path, APPEND, self.admin)
        self.assertEqual(Product.objects.get(sku='OLD').current_stock, Decimal('7'))
        self.assertEqual(first.added['Produits'], 2)
        state = database_state()
        second = execute(path, APPEND, self.admin)
        self.assertEqual(second.added, {})
        self.assertEqual(len(second.skipped), sum(first.added.values()))
        self.assertEqual(database_state(), state)
        self.assertEqual(self.archives(), [], 'un ajout ne remplace rien : pas de sauvegarde « avant import »')

    def test_history_touching_an_existing_product_is_skipped_entirely(self):
        Product.objects.create(name='riz', sku='AUTRE', price=1, current_stock=3)
        rows = workbook_rows()
        rows['Lignes_vente'].append(dict(rows['Lignes_vente'][0], produit='A-2', quantite=1))
        rows['Ventes'][0].update(montant_total=600, montant_paye=600)
        rows['Paiements'][0]['montant'] = 600
        rows['Produits'][1]['stock_final_attendu'] = 3.5
        result = execute(self.write(rows), APPEND, self.admin)
        self.assertEqual(Product.objects.get(sku='AUTRE').current_stock, Decimal('3'))
        self.assertEqual(Product.objects.get(sku='A-1').current_stock, Decimal('29'))
        self.assertEqual(list(DonneeVente.objects.values_list('numero_vente', flat=True)), ['VT-T2'])
        self.assertFalse(TransactionPaiement.objects.exists())
        self.assertIn(('Ventes', 'VT-T1'), {(item['sheet'], item['key']) for item in result.skipped})

    def test_refused_when_skipping_documents_would_make_the_stock_negative(self):
        Product.objects.create(name='Riz', sku='AUTRE', price=1, current_stock=3)
        rows = workbook_rows()
        # L'achat contient le produit déjà présent : il est ignoré, et la vente de 25 n'a plus son stock.
        rows['Lignes_achat'].append(dict(rows['Lignes_achat'][0], produit='A-2', quantite=1))
        rows['Achats'][0].update(montant_total=1260, montant_paye=1260)
        rows['Lignes_vente'][0]['quantite'] = 25
        rows['Ventes'][0].update(montant_total=2500, montant_paye=2500)
        rows['Paiements'][0]['montant'] = 2500
        rows['Produits'][0]['stock_final_attendu'] = 4
        rows['Produits'][1]['stock_final_attendu'] = 5.5
        rows['Lignes_inventaire'][0].update(quantite_theorique=4, quantite_physique=4)
        path, before = self.write(rows), database_state()
        with self.assertRaises(ImportRefused) as refused:
            execute(path, APPEND, self.admin)
        self.assertIn('Stock insuffisant', str(refused.exception.issues[0]))
        self.assertEqual(database_state(), before)


class ValidationTests(EngineCase):
    def issues(self, change):
        rows = workbook_rows()
        change(rows)
        return ' | '.join(str(issue) for issue in analyze(self.write(rows)).issues)

    def test_the_reference_workbook_is_valid(self):
        self.assertEqual(analyze(self.write()).issues, [])

    def test_business_rules(self):
        def two_automatic_refunds(rows):
            rows['Remboursements'][0]['montant'] = 1
            rows['Remboursements'].append(dict(rows['Remboursements'][0], reference='RB-2'))

        cases = {
            'Ventes, ligne 2, colonne « montant_total »': lambda r: r['Ventes'][0].update(montant_total=999),
            'Ventes, ligne 2, colonne « montant_paye »': lambda r: r['Ventes'][0].update(montant_paye=501),
            'Stock insuffisant': lambda r: r['Mouvements'][0].update(quantite=1000),
            'Le stock calculé vaut': lambda r: r['Produits'][0].update(stock_final_attendu=99),
            'Les remboursements dépassent': lambda r: r['Remboursements'][0].update(montant=101),
            'Un seul remboursement': two_automatic_refunds,
            'Variante « Rouge » inconnue': lambda r: r['Lignes_vente'][0].update(variante='Rouge'),
            'Obligatoire pour un achat livré': lambda r: r['Achats'][0].update(livraison_actuelle=None),
            '2 décimales au maximum': lambda r: r['Lignes_vente'][0].update(quantite=1.234),
            'Aucune ligne dans Lignes_vente': lambda r: r['Lignes_vente'].pop(0),
        }
        for expected, change in cases.items():
            with self.subTest(expected):
                self.assertIn(expected, self.issues(change))

    def test_every_invalid_file_is_explained_and_writes_nothing(self):
        folder = self.folder / 'invalides'
        write_invalid_files(folder, Simulation('small').run())
        expected = {
            'feuille_manquante.xlsx': ('Produits', 'Feuille manquante'),
            'colonne_manquante.xlsx': ('sku', 'Colonne manquante'),
            'type_inconnu.xlsx': ('Mouvements', 'TELEPORT'),
            'quantite_negative.xlsx': ('Lignes_vente', 'négative'),
            'date_illisible.xlsx': ('Ventes', 'Date illisible'),
            'doublon.xlsx': ('Produits', 'Doublon'),
            'erreur_au_milieu.xlsx': ('Lignes_vente', 'SKU-INCONNU'),
            'pas_un_excel.xlsx': ('Fichier', 'n’est pas un classeur Excel'),
        }
        before = database_state()
        for name, fragments in expected.items():
            with self.subTest(name):
                with self.assertRaises(ImportRefused) as refused:
                    execute(folder / name, REPLACE, self.admin)
                message = str(refused.exception.issues[0])
                for fragment in fragments:
                    self.assertIn(fragment, message)
        self.assertEqual(database_state(), before)
        self.assertEqual(self.archives(), [], 'fichier invalide : rien n’est lancé')

    def test_another_excel_file_is_rejected(self):
        path = self.folder / 'autre.xlsx'
        Workbook().save(path)
        self.assertIn('n’est pas un classeur d’import complet', str(analyze(path).issues[0]))


class CommandTests(EngineCase):
    def run_command(self, *args, answers=()):
        output, errors = StringIO(), StringIO()
        with mock.patch('builtins.input', side_effect=list(answers) + [EOFError]):
            call_command('importer_donnees', *args, stdout=output, stderr=errors)
        return output.getvalue()

    def test_dry_run_writes_nothing(self):
        self.existing_data()
        before = database_state()
        output = self.run_command(str(self.write()), '--dry-run')
        self.assertIn('Effacés : ', output)
        self.assertIn('éléments seront ajoutés', output)
        self.assertEqual(database_state(), before)
        self.assertFalse(BackupRun.objects.exists())

    def test_cancelling_at_each_step_writes_nothing(self):
        self.existing_data()
        path, before = str(self.write()), database_state()
        for answers in (['3'], [''], ['1', 'effacer'], []):
            with self.subTest(answers=answers):
                self.assertIn('Importation annulée', self.run_command(path, answers=answers))
        self.assertIn('Importation annulée', self.run_command(path, '--mode', 'replace'))
        self.assertEqual(database_state(), before)

    def test_replace_after_confirmation_and_append_without_one(self):
        self.existing_data()
        path = str(self.write())
        self.assertIn('importation réussie', self.run_command(path, answers=['1', 'EFFACER']))
        self.assertFalse(Product.objects.filter(sku='OLD').exists())
        self.assertIn('Données ajoutées avec succès', self.run_command(path, '--mode', 'append'))
        self.assertEqual(Product.objects.count(), 2)

    def test_invalid_file_ends_with_an_error(self):
        rows = workbook_rows()
        rows['Ventes'][0]['montant_total'] = 1
        with self.assertRaisesMessage(CommandError, 'Aucune donnée n’a été modifiée'):
            self.run_command(str(self.write(rows)), '--mode', 'replace', '--yes')


class DecimalQuantityTests(EngineCase):
    @unittest.expectedFailure
    def test_stock_emptied_by_tenths(self):
        """Défaut antérieur à l'import : `apply_movement` compare des flottants SQLite (0,3 - 0,1 - 0,1 < 0,1).

        L'import est alors refusé en entier. À retirer d'ici quand `stock.services` sera corrigé.
        """
        rows = workbook_rows()
        rows['Produits'][1].update(stock_initial=0.3, stock_final_attendu=0)
        for index in (2, 3, 4):
            rows['Mouvements'].append(dict(rows['Mouvements'][0], reference=f'MVT-{index}', type='OUT',
                                           produit='A-2', quantite=0.1, date=at(8, index)))
        execute(self.write(rows), REPLACE, self.admin)
        self.assertEqual(Product.objects.get(sku='A-2').current_stock, Decimal('0'))


class ErasureListTests(SimpleTestCase):
    """La liste validée : tout nouveau modèle doit être rangé parmi les effacés ou les conservés."""

    KEPT = {
        'accounts.User', 'accounts.Role', 'auth.Group', 'auth.Permission', 'authtoken.Token', 'authtoken.TokenProxy',
        'admin.LogEntry', 'contenttypes.ContentType', 'sessions.Session', 'core.SystemSettings', 'core.LLMConfig',
        'core.LLMUsage', 'core.BackupRun', 'core.GeneratedReport', 'core.PDFHistorique', 'django_q.Task',
        'django_q.Success', 'django_q.Failure', 'django_q.Schedule', 'django_q.OrmQ',
    }

    def kept(self, model):
        owner = model._meta.auto_created
        return model._meta.label in self.KEPT or bool(owner and owner._meta.label in self.KEPT)

    def test_every_model_is_either_erased_or_kept(self):
        erased = {queryset.model for _, queryset in erasure.targets()}
        models = set(apps.get_models(include_auto_created=True))
        self.assertEqual(sorted(m._meta.label for m in models - erased if not self.kept(m)), [])
        self.assertEqual(sorted(m._meta.label for m in erased if self.kept(m)), [])

    def test_no_kept_model_points_to_an_erased_one(self):
        erased = {queryset.model for _, queryset in erasure.targets()}
        dangling = [f'{model._meta.label}.{field.name}'
                    for model in set(apps.get_models(include_auto_created=True)) - erased
                    for field in model._meta.get_fields()
                    if field.is_relation and field.concrete and field.related_model in erased]
        self.assertEqual(dangling, [])
