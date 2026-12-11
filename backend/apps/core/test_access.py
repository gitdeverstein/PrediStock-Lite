"""Règle de lecture des ventes, achats et remboursements (apps.core.access), dans les deux modes.

shared : tout utilisateur connecté lit tout ; seuls le propriétaire et l'administrateur modifient ou suppriment.
owner  : chacun ne lit que ses documents ; l'administrateur voit tout.
Le chat ne montre jamais plus que l'API au même utilisateur.
"""
import os
import subprocess
import sys
from decimal import Decimal
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured
from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.catalogue.models import Product, Supplier
from apps.commandes.models import BonCommande, ContenuDans, DonneeVente, ProduitDonneeVente, Remboursement
from apps.core import access

BACKEND_DIR = Path(__file__).resolve().parents[2]


def items(response):
    """Liste d'objets d'une réponse de liste, quelle que soit l'enveloppe (brute, paginée ou StandardResponse)."""
    data = response.data
    if isinstance(data, dict):
        data = data.get('data', data)
        if isinstance(data, dict):
            data = data.get('results', data)
    return list(data)


class DocumentFixture(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.a = User.objects.create_user(username='acces-a', email='a@exemple.invalid')
        cls.b = User.objects.create_user(username='acces-b', email='b@exemple.invalid')
        cls.admin = User.objects.create_user(username='acces-admin', email='admin@exemple.invalid', role='Administrateur')
        supplier = Supplier.objects.create(name='Fournisseur accès', email='f@exemple.invalid')
        cls.rice = Product.objects.create(name='Riz accès', sku='ACC-RIZ', price=10, current_stock=1000)
        cls.sugar = Product.objects.create(name='Sucre accès', sku='ACC-SUC', price=5, current_stock=1000)
        cls.docs = {}
        for owner, product, quantity in ((cls.a, cls.rice, 7), (cls.b, cls.sugar, 3)):
            sale = DonneeVente.objects.create(utilisateur=owner, status='Livré', montant_total=quantity * 10)
            ProduitDonneeVente.objects.create(donnee_vente=sale, produit=product, quantite=quantity, prix_unitaire=10)
            purchase = BonCommande.objects.create(utilisateur=owner, fournisseur=supplier, montant_total=quantity * 4)
            ContenuDans.objects.create(bon_commande=purchase, produit=product, quantite=quantity, prix_unitaire=4)
            refund = Remboursement.objects.create(source_type='Vente', source_id=sale.pk, montant=1, quantite=1, produit=product)
            cls.docs[owner.username] = {'sale': sale, 'purchase': purchase, 'refund': refund}
        cls.orphan = Remboursement.objects.create(source_type='Retour', montant=2, quantite=1)

    def client_for(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    def read_ids(self, user):
        client = self.client_for(user)
        return {
            'sales': {row['id'] for row in items(client.get('/api/commandes/donnee-vente/'))},
            'purchases': {row['id'] for row in items(client.get('/api/commandes/bon-commande/'))},
            'refunds': {row['id'] for row in items(client.get('/api/commandes/remboursements/'))},
            'sale_lines': {row['id'] for row in items(client.get('/api/commandes/produit-dv/'))},
            'purchase_lines': {row['id'] for row in items(client.get('/api/commandes/contenu-dans/'))},
        }

    def owned(self, *users, orphan=False):
        sales = [self.docs[u.username]['sale'] for u in users]
        purchases = [self.docs[u.username]['purchase'] for u in users]
        refunds = {self.docs[u.username]['refund'].pk for u in users} | ({self.orphan.pk} if orphan else set())
        return {
            'sales': {s.pk for s in sales},
            'purchases': {p.pk for p in purchases},
            'refunds': refunds,
            'sale_lines': set(ProduitDonneeVente.objects.filter(donnee_vente__in=sales).values_list('pk', flat=True)),
            'purchase_lines': set(ContenuDans.objects.filter(bon_commande__in=purchases).values_list('pk', flat=True)),
        }


@override_settings(DOCUMENT_READ_POLICY='shared')
class SharedPolicyTests(DocumentFixture):
    def test_every_signed_in_user_reads_every_document(self):
        everything = self.owned(self.a, self.b, orphan=True)
        for user in (self.a, self.b, self.admin):
            with self.subTest(user=user.username):
                self.assertEqual(self.read_ids(user), everything)

    def test_only_the_owner_or_an_administrator_may_change_or_delete(self):
        theirs = self.docs['acces-a']
        b = self.client_for(self.b)
        self.assertEqual(b.patch(f"/api/commandes/donnee-vente/{theirs['sale'].pk}/", {'mode_paiement': 'Virement'}, format='json').status_code, 403)
        self.assertEqual(b.delete(f"/api/commandes/donnee-vente/{theirs['sale'].pk}/").status_code, 403)
        self.assertEqual(b.patch(f"/api/commandes/bon-commande/{theirs['purchase'].pk}/", {'mode_paiement': 'Virement'}, format='json').status_code, 403)
        self.assertEqual(b.delete(f"/api/commandes/bon-commande/{theirs['purchase'].pk}/").status_code, 403)
        self.assertEqual(b.patch(f"/api/commandes/remboursements/{theirs['refund'].pk}/", {'notes': 'x'}, format='json').status_code, 403)
        self.assertTrue(DonneeVente.objects.filter(pk=theirs['sale'].pk).exists())
        owner = self.client_for(self.a)
        self.assertEqual(owner.patch(f"/api/commandes/remboursements/{theirs['refund'].pk}/", {'notes': 'ok'}, format='json').status_code, 200)

    def test_analytics_cover_the_whole_company(self):
        for user in (self.a, self.b):
            data = self.client_for(user).get('/api/commandes/analytics/').data['data']
            self.assertEqual((data['sale_count'], data['purchase_count']), (2, 2))


@override_settings(DOCUMENT_READ_POLICY='owner')
class OwnerPolicyTests(DocumentFixture):
    def test_each_user_reads_only_their_documents(self):
        self.assertEqual(self.read_ids(self.a), self.owned(self.a))
        self.assertEqual(self.read_ids(self.b), self.owned(self.b))

    def test_administrator_reads_everything(self):
        self.assertEqual(self.read_ids(self.admin), self.owned(self.a, self.b, orphan=True))

    def test_another_users_document_is_not_found(self):
        theirs = self.docs['acces-a']
        b = self.client_for(self.b)
        self.assertEqual(b.get(f"/api/commandes/donnee-vente/{theirs['sale'].pk}/").status_code, 404)
        self.assertEqual(b.get(f"/api/commandes/remboursements/{theirs['refund'].pk}/").status_code, 404)

    def test_analytics_are_limited_to_the_users_documents(self):
        data = self.client_for(self.b).get('/api/commandes/analytics/').data['data']
        self.assertEqual((data['sale_count'], data['purchase_count'], data['total_sales']), (1, 1, 30.0))
        data = self.client_for(self.admin).get('/api/commandes/analytics/').data['data']
        self.assertEqual((data['sale_count'], data['purchase_count']), (2, 2))


class ChatMatchesApiTests(DocumentFixture):
    """Les meilleures ventes du chat sont calculées sur les mêmes lignes que celles que l'API montre."""

    def api_top_sales(self, user):
        client = self.client_for(user)
        visible_sales = {row['id']: row for row in items(client.get('/api/commandes/donnee-vente/'))}
        totals = {}
        for line in items(client.get('/api/commandes/produit-dv/')):
            sale = visible_sales.get(line['donnee_vente'])
            if not sale or sale['status'] != 'Livré' or not line['produit']:
                continue
            totals[line['produit']] = totals.get(line['produit'], Decimal(0)) + Decimal(str(line['quantite']))
        names = dict(Product.objects.values_list('pk', 'name'))
        return sorted(((names[pk], qty) for pk, qty in totals.items()), key=lambda item: (-item[1], item[0]))

    def chat_top_sales(self, user):
        response = self.client_for(user).post('/api/forecasting/chat/', {'message': 'meilleures ventes'}, format='json')
        self.assertEqual(response.status_code, 200)
        return sorted(((row[0], Decimal(str(row[1]))) for row in response.data['data'].get('rows', [])), key=lambda item: (-item[1], item[0]))

    def test_chat_equals_api_in_both_modes(self):
        for policy in ('shared', 'owner'):
            with override_settings(DOCUMENT_READ_POLICY=policy):
                for user in (self.a, self.b, self.admin):
                    with self.subTest(policy=policy, user=user.username):
                        self.assertEqual(self.chat_top_sales(user), self.api_top_sales(user))
        with override_settings(DOCUMENT_READ_POLICY='owner'):
            self.assertEqual([name for name, _ in self.chat_top_sales(self.b)], ['Sucre accès'], "B never sees A's sales")


class InvalidPolicyTests(SimpleTestCase):
    def test_settings_reject_an_unknown_policy(self):
        from config.settings import _document_read_policy
        self.assertEqual(_document_read_policy(None), 'shared')
        self.assertEqual(_document_read_policy(' Owner '), 'owner')
        with self.assertRaises(ImproperlyConfigured):
            _document_read_policy('everyone')

    def test_runtime_rejects_an_unknown_policy(self):
        with override_settings(DOCUMENT_READ_POLICY='everyone'), self.assertRaises(ImproperlyConfigured):
            access.read_policy()

    def test_the_server_refuses_to_start(self):
        env = {**os.environ, 'DOCUMENT_READ_POLICY': 'everyone', 'DJANGO_SETTINGS_MODULE': 'config.settings',
               'PYTHONIOENCODING': 'utf-8'}
        result = subprocess.run([sys.executable, '-X', 'utf8', 'manage.py', 'check'], cwd=BACKEND_DIR, env=env,
                                capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=120)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('DOCUMENT_READ_POLICY', result.stderr)
