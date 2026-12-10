from decimal import Decimal
from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework.authtoken.models import Token
from rest_framework.exceptions import ValidationError

from apps.accounts.models import User
from apps.catalogue.models import Category, Product, ProduitDv, Supplier
from apps.commandes.models import BonCommande, ContenuDans, DonneeVente, ProduitDonneeVente
from apps.stock.models import MouvementStock
from apps.stock.services import apply_movement


class P0IntegrityTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_superuser(
            username='admin', email='admin@test.com', password='AdminPassword123!',
            role='Administrateur', status='active',
        )
        self.user = User.objects.create_user(
            username='user', email='user@test.com', password='UserPassword123!',
            role='Utilisateur', status='active',
        )
        self.category = Category.objects.create(name='Test Category')
        self.supplier = Supplier.objects.create(name='Test Supplier')
        self.product = Product.objects.create(
            name='Produit P0', category=self.category, supplier=self.supplier,
            current_stock=100, price=Decimal('10.00'),
        )

    def test_parent_stock_cannot_drop_below_variant_allocation(self):
        """Invariant: parent stock cannot drop below the sum of variant stocks."""
        variant = ProduitDv.objects.create(product=self.product, designation='Var 1', nombre=90)
        # Attempting an OUT of 20 on the parent directly (no variant) when 90 is allocated
        mvt = MouvementStock(
            produit=self.product, produit_dv=None, quantity=Decimal('20'),
            movement_type='OUT', utilisateur=self.admin,
        )
        with self.assertRaises(ValidationError) as ctx:
            apply_movement(mvt)
        self.assertIn('Stock non alloué insuffisant', str(ctx.exception))
        self.product.refresh_from_db()
        self.assertEqual(self.product.current_stock, 100)

        # An OUT of 5 on the parent (leaving 95 >= 90) must succeed
        mvt_valid = MouvementStock(
            produit=self.product, produit_dv=None, quantity=Decimal('5'),
            movement_type='OUT', utilisateur=self.admin,
        )
        apply_movement(mvt_valid)
        self.product.refresh_from_db()
        self.assertEqual(self.product.current_stock, 95)

    def test_line_discount_cannot_exceed_gross_amount_on_patch(self):
        """A line discount cannot exceed gross amount on direct PATCH."""
        vente = DonneeVente.objects.create(
            utilisateur=self.user, montant_total=Decimal('30.00'),
            status=DonneeVente.Status.EN_ATTENTE,
        )
        line = ProduitDonneeVente.objects.create(
            donnee_vente=vente, produit=self.product,
            quantite=Decimal('3'), prix_unitaire=Decimal('10.00'), remise_applique=Decimal('0'),
        )
        self.client.force_authenticate(user=self.user)
        # Attempt to patch discount to 100 (gross is 30)
        res = self.client.patch(f'/api/commandes/produit-dv/{line.id}/', {'remise_applique': '100.00'})
        self.assertEqual(res.status_code, 400)
        line.refresh_from_db()
        self.assertEqual(line.remise_applique, Decimal('0'))

    def test_sale_total_recalculated_on_line_patch_and_delete(self):
        """Updating or deleting a sale line must recalculate the sale total."""
        vente = DonneeVente.objects.create(
            utilisateur=self.user, montant_total=Decimal('20.00'),
            status=DonneeVente.Status.EN_ATTENTE,
        )
        line = ProduitDonneeVente.objects.create(
            donnee_vente=vente, produit=self.product,
            quantite=Decimal('2'), prix_unitaire=Decimal('10.00'), remise_applique=Decimal('0'),
        )
        self.assertEqual(vente.montant_total, Decimal('20.00'))

        self.client.force_authenticate(user=self.user)
        # Patch quantity to 3 -> total must become 30
        res = self.client.patch(f'/api/commandes/produit-dv/{line.id}/', {'quantite': '3'})
        self.assertEqual(res.status_code, 200)
        vente.refresh_from_db()
        self.assertEqual(vente.montant_total, Decimal('30.00'))

        # Delete line -> total must become 0
        res_del = self.client.delete(f'/api/commandes/produit-dv/{line.id}/')
        self.assertEqual(res_del.status_code, 204)
        vente.refresh_from_db()
        self.assertEqual(vente.montant_total, Decimal('0'))

    def test_purchase_total_recalculated_on_line_patch_and_delete(self):
        """Updating or deleting a purchase line must recalculate the order total."""
        bc = BonCommande.objects.create(
            utilisateur=self.user, fournisseur=self.supplier, montant_total=Decimal('20.00'),
            status=BonCommande.Status.EN_ATTENTE,
        )
        line = ContenuDans.objects.create(
            bon_commande=bc, produit=self.product,
            quantite=Decimal('2'), prix_unitaire=Decimal('10.00'),
        )
        self.assertEqual(bc.montant_total, Decimal('20.00'))

        self.client.force_authenticate(user=self.user)
        # Patch quantity to 4 -> total must become 40
        res = self.client.patch(f'/api/commandes/contenu-dans/{line.id}/', {'quantite': '4'})
        self.assertEqual(res.status_code, 200)
        bc.refresh_from_db()
        self.assertEqual(bc.montant_total, Decimal('40.00'))

        # Delete line -> total must become 0
        res_del = self.client.delete(f'/api/commandes/contenu-dans/{line.id}/')
        self.assertEqual(res_del.status_code, 204)
        bc.refresh_from_db()
        self.assertEqual(bc.montant_total, Decimal('0'))

    def test_inactive_status_disables_login_and_deletes_token(self):
        """Setting status='inactive' sets is_active=False and revokes token."""
        token = Token.objects.create(user=self.user)
        self.assertTrue(self.user.is_active)
        self.assertEqual(self.user.status, 'active')

        # Deactivate user
        self.user.status = 'inactive'
        self.user.save()
        self.user.refresh_from_db()
        self.assertFalse(self.user.is_active)
        # Token must be deleted
        self.assertFalse(Token.objects.filter(pk=token.pk).exists())

        # Attempt to authenticate with token via API
        self.client.credentials(HTTP_AUTHORIZATION=f'Token {token.key}')
        res = self.client.get('/api/accounts/profile/')
        self.assertEqual(res.status_code, 401)
