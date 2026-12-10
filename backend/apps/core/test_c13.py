"""Business regression for the chatbot's sales ranking on the current line schema."""
from unittest.mock import patch

from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.catalogue.models import Product
from apps.commandes.models import DonneeVente, ProduitDonneeVente


class SalesRankingTests(TestCase):
    def test_ranking_uses_line_quantities_and_discounts_only_for_delivered_sales(self):
        user = User.objects.create_user(username='c13')
        first = Product.objects.create(name='Article A', sku='C13A', current_stock=1000)
        second = Product.objects.create(name='Article B', sku='C13B', current_stock=1000)
        sale = DonneeVente.objects.create(status='Livré', montant_total=9999, remise_globale=9)
        ProduitDonneeVente.objects.create(donnee_vente=sale, produit=first, quantite=2,
            prix_unitaire=10, remise_applique=3)
        ProduitDonneeVente.objects.create(donnee_vente=sale, produit=second, quantite=3,
            prix_unitaire=20, remise_applique=2)
        next_sale = DonneeVente.objects.create(status='Livré', montant_total=9999)
        ProduitDonneeVente.objects.create(donnee_vente=next_sale, produit=first, quantite=5,
            prix_unitaire=4, remise_applique=1)
        for state in ['Annulé', 'En attente']:
            ignored = DonneeVente.objects.create(status=state, montant_total=9999)
            ProduitDonneeVente.objects.create(donnee_vente=ignored, produit=second,
                quantite=100, prix_unitaire=100)
        client = APIClient(); client.force_authenticate(user)
        with patch('requests.post', side_effect=AssertionError('No external fallback')):
            response = client.post('/api/forecasting/chat/', {'message': 'meilleures ventes'}, format='json')
        self.assertEqual(response.status_code, 200)
        result = response.data['data']
        self.assertEqual(result['rows'], [('Article A', 7, 36), ('Article B', 3, 58)])
        self.assertEqual(result['source'], 'PrediStock')
        self.assertNotIn('€', result['user_friendly_response'])
        self.assertIn('remises globales non réparties', result['user_friendly_response'])
