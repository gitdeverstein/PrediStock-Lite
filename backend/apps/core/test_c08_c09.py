"""Regression proofs for atomic documents and cookie CSRF protection."""
from decimal import Decimal
from unittest.mock import patch

from django.test import TestCase
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.catalogue.models import Product
from apps.commandes.models import BonCommande, ContenuDans, DonneeVente, ProduitDonneeVente
from apps.commandes.serializers import BonCommandeSerializer, DonneeVenteSerializer
from apps.stock.models import MouvementStock


class AtomicDocumentsTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='c08', password='TestPass123')
        self.product = Product.objects.create(name='C08', sku='C08', price=10, current_stock=100)
        self.lines = [
            {'produit': self.product.pk, 'quantite': 2, 'prix_unitaire': 10},
            {'produit': self.product.pk, 'quantite': 3, 'prix_unitaire': 10},
        ]

    def assert_unchanged(self):
        self.product.refresh_from_db()
        self.assertEqual(self.product.current_stock, Decimal('100'))
        self.assertFalse(MouvementStock.objects.exists())

    def test_second_sale_line_write_failure_rolls_back_header_line_and_stock(self):
        serializer = DonneeVenteSerializer(data={'status': DonneeVente.Status.VALIDE, 'lignes_data': self.lines})
        self.assertTrue(serializer.is_valid(), serializer.errors)
        create_line = ProduitDonneeVente.objects.create
        calls = 0

        def fail_second(**kwargs):
            nonlocal calls
            calls += 1
            if calls == 2:
                raise RuntimeError('second line write failed')
            return create_line(**kwargs)

        with patch.object(ProduitDonneeVente.objects, 'create', side_effect=fail_second):
            with self.assertRaisesRegex(RuntimeError, 'second line'):
                serializer.save(utilisateur=self.user)
        self.assertEqual(calls, 2)
        self.assertFalse(DonneeVente.objects.exists())
        self.assertFalse(ProduitDonneeVente.objects.exists())
        self.assert_unchanged()

    def test_second_purchase_line_write_failure_rolls_back_header_line_and_stock(self):
        serializer = BonCommandeSerializer(data={'status': BonCommande.Status.LIVRE, 'lignes_data': self.lines})
        self.assertTrue(serializer.is_valid(), serializer.errors)
        create_line = ContenuDans.objects.create
        calls = 0

        def fail_second(**kwargs):
            nonlocal calls
            calls += 1
            if calls == 2:
                raise RuntimeError('second line write failed')
            return create_line(**kwargs)

        with patch.object(ContenuDans.objects, 'create', side_effect=fail_second):
            with self.assertRaisesRegex(RuntimeError, 'second line'):
                serializer.save(utilisateur=self.user)
        self.assertEqual(calls, 2)
        self.assertFalse(BonCommande.objects.exists())
        self.assertFalse(ContenuDans.objects.exists())
        self.assert_unchanged()


class CookieCsrfTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='c09', email='c09@example.invalid', password='TestPass123')
        self.token = Token.objects.create(user=self.user)

    def test_cookie_rejects_missing_csrf_and_untrusted_origin_without_mutation(self):
        client = APIClient(enforce_csrf_checks=True)
        client.cookies['auth_token'] = self.token.key
        endpoint = '/api/accounts/profile/'
        self.assertEqual(client.patch(endpoint, {'first_name': 'Wrong'}, format='multipart').status_code, 403)
        csrf = client.get('/api/accounts/csrf/').data['data']['csrfToken']
        self.assertEqual(client.patch(endpoint, {'first_name': 'Wrong'}, format='multipart',
            HTTP_X_CSRFTOKEN=csrf, HTTP_ORIGIN='https://untrusted.invalid').status_code, 403)
        self.user.refresh_from_db()
        self.assertIsNone(self.user.first_name)
        self.assertEqual(client.patch(endpoint, {'first_name': 'Allowed'}, format='multipart',
            HTTP_X_CSRFTOKEN=csrf).status_code, 200)

    def test_invalid_authorization_header_cannot_bypass_cookie_csrf(self):
        client = APIClient(enforce_csrf_checks=True)
        client.cookies['auth_token'] = self.token.key
        client.credentials(HTTP_AUTHORIZATION='Bearer invalid')
        self.assertEqual(client.patch('/api/accounts/profile/', {'first_name': 'Wrong'},
            format='multipart').status_code, 403)
        self.user.refresh_from_db()
        self.assertIsNone(self.user.first_name)

    def test_public_registration_requires_csrf(self):
        client = APIClient(enforce_csrf_checks=True)
        payload = {'email': 'new-c09@example.invalid', 'password': 'TestPass123'}
        self.assertEqual(client.post('/api/accounts/register/', payload, format='json').status_code, 403)
        self.assertFalse(User.objects.filter(email=payload['email']).exists())
        csrf = client.get('/api/accounts/csrf/').data['data']['csrfToken']
        self.assertEqual(client.post('/api/accounts/register/', payload, format='json',
            HTTP_X_CSRFTOKEN=csrf).status_code, 201)
