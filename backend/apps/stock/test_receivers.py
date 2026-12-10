from django.test import TestCase, override_settings
from django.urls import reverse
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.catalogue.models import Product

from .models import HistoriqueSeuilStock, MouvementStock


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class CatalogueStockSignalsTests(TestCase):
    """`catalogue` n'importe plus `stock` : le lien passe par signaux (apps/stock/receivers.py)."""

    def setUp(self):
        self.user = User.objects.create_user(username='sig', email='sig@example.invalid', role='Administrateur')
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_product_creation_traces_initial_threshold(self):
        response = self.client.post('/api/catalogue/products/', {
            'name': 'Haricots', 'sku': 'SKU-SIG', 'price': 10, 'current_stock': 5,
            'stock_threshold': 12, 'unite_mesure': 'Kg',
        }, format='json')
        self.assertEqual(response.status_code, 201)
        history = HistoriqueSeuilStock.objects.get(produit__name='Haricots')
        self.assertEqual((history.ancien_seuil, history.nouveau_seuil), (0, 12))
        self.assertEqual(history.utilisateur, self.user)
        self.assertEqual(history.raison, 'Création de produit')

    def test_product_deletion_removes_threshold_history_and_keeps_movements(self):
        product = Product.objects.create(name='Riz', sku='SKU-RIZ')
        HistoriqueSeuilStock.objects.create(produit=product, ancien_seuil=0, nouveau_seuil=3)
        movement = MouvementStock.objects.create(produit=product, movement_type='IN', quantity=4)
        response = self.client.delete(f'/api/catalogue/products/{product.pk}/')
        self.assertEqual(response.status_code, 200)
        self.assertFalse(HistoriqueSeuilStock.objects.exists())
        movement.refresh_from_db()
        self.assertIsNone(movement.produit)

    def test_moved_routes_keep_their_url_names(self):
        self.assertEqual(reverse('produit-dv-list'), '/api/catalogue/produits-dv/')
        self.assertEqual(reverse('revenue-mensuel'), '/api/catalogue/revenues/mensuel/')


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class StockLevelConversionTests(TestCase):
    """`current_stock` (produit) et `nombre` (variante) ne sont plus écrits directement :
    chaque changement laisse un mouvement dans le journal."""

    def setUp(self):
        self.user = User.objects.create_user(username='lvl', email='lvl@example.invalid', role='Administrateur')
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def product(self, stock=0):
        product = Product.objects.create(name='Maïs', sku='SKU-MAIS')
        if stock:
            Product.objects.filter(pk=product.pk).update(current_stock=stock)
        return product

    def test_initial_stock_becomes_an_in_movement(self):
        response = self.client.post('/api/catalogue/products/', {
            'name': 'Blé', 'sku': 'SKU-BLE', 'price': 10, 'current_stock': 50, 'stock_threshold': 5,
        }, format='json')
        self.assertEqual(response.status_code, 201)
        self.assertEqual(float(response.data['data']['current_stock']), 50)
        movement = MouvementStock.objects.get(produit__name='Blé')
        self.assertEqual((movement.movement_type, float(movement.quantity), movement.reason), ('IN', 50, 'Stock initial'))
        self.assertEqual(movement.utilisateur, self.user)

    def test_stock_correction_becomes_a_signed_adjustment(self):
        product = self.product(stock=50)
        url = f'/api/catalogue/products/{product.pk}/'
        response = self.client.patch(url, {'current_stock': 120}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(float(response.data['data']['current_stock']), 120)
        self.assertEqual(self.client.patch(url, {'current_stock': 20}, format='json').status_code, 200)
        deltas = list(MouvementStock.objects.filter(produit=product, movement_type='ADJUSTMENT')
                      .order_by('id').values_list('quantity', flat=True))
        self.assertEqual([float(d) for d in deltas], [70, -100])
        product.refresh_from_db()
        self.assertEqual(float(product.current_stock), 20)

    def test_unchanged_stock_creates_no_movement(self):
        product = self.product(stock=50)
        response = self.client.patch(f'/api/catalogue/products/{product.pk}/', {'current_stock': 50, 'price': 12}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertFalse(MouvementStock.objects.exists())

    def test_correction_below_allocated_stock_is_rejected_and_rolled_back(self):
        from apps.catalogue.models import ProduitDv
        product = self.product(stock=50)
        ProduitDv.objects.create(product=product, designation='Sac', nombre=40)
        response = self.client.patch(f'/api/catalogue/products/{product.pk}/', {'current_stock': 10, 'price': 99}, format='json')
        self.assertEqual(response.status_code, 400)
        product.refresh_from_db()
        self.assertEqual((float(product.current_stock), product.price), (50, product.price))
        self.assertNotEqual(product.price, 99)
        self.assertFalse(MouvementStock.objects.exists())

    def test_negative_stock_is_rejected(self):
        product = self.product(stock=5)
        response = self.client.patch(f'/api/catalogue/products/{product.pk}/', {'current_stock': -3}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertFalse(MouvementStock.objects.exists())

    def test_variant_level_becomes_signed_allocations(self):
        from apps.catalogue.models import ProduitDv
        product = self.product(stock=100)
        variant = ProduitDv.objects.create(product=product, designation='Sac 1kg', nombre=0)
        url = f'/api/catalogue/produits-dv/{variant.pk}/'
        self.assertEqual(self.client.patch(url, {'nombre': 60}, format='json').status_code, 200)
        self.assertEqual(self.client.patch(url, {'nombre': 25}, format='json').status_code, 200)
        moves = list(MouvementStock.objects.filter(produit_dv=variant, movement_type='ALLOCATION')
                     .order_by('id').values_list('quantity', flat=True))
        self.assertEqual([float(m) for m in moves], [60, -35])
        variant.refresh_from_db()
        product.refresh_from_db()
        self.assertEqual((float(variant.nombre), float(product.current_stock)), (25, 100))

    def test_variant_cannot_exceed_unallocated_stock(self):
        from apps.catalogue.models import ProduitDv
        product = self.product(stock=30)
        variant = ProduitDv.objects.create(product=product, designation='Sac', nombre=0)
        response = self.client.patch(f'/api/catalogue/produits-dv/{variant.pk}/', {'nombre': 31}, format='json')
        self.assertEqual(response.status_code, 400)
        variant.refresh_from_db()
        self.assertEqual(float(variant.nombre), 0)
        self.assertFalse(MouvementStock.objects.exists())

    def test_import_stock_level_goes_through_movements(self):
        from apps.forecasting.runner import ETLRunner
        runner = ETLRunner(data_id=None, update=False)
        runner.user_id = self.user.pk
        product = self.product()
        runner.apply_stock_level(product, 15, created=True)
        runner.apply_stock_level(product, 40, created=False)
        product.refresh_from_db()
        self.assertEqual(float(product.current_stock), 40)
        self.assertEqual(list(MouvementStock.objects.order_by('id').values_list('movement_type', flat=True)), ['IN', 'ADJUSTMENT'])
