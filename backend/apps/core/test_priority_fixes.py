from datetime import date
from decimal import Decimal
from unittest.mock import patch

from django.test import TestCase, override_settings
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from apps.accounts.models import Role, User
from apps.catalogue.models import Product, ProduitDv
from apps.commandes.models import BonCommande, ContenuDans, DonneeVente, ProduitDonneeVente
from apps.commandes.serializers import DonneeVenteSerializer
from apps.core.models import GeneratedReport
from apps.stock.models import HistoriqueSeuilStock, MouvementStock
from apps.stock.services import cancel_movement


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class PriorityFixTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='owner', email='owner@example.invalid', role='Utilisateur')
        self.other = User.objects.create_user(username='other', email='other@example.invalid', role='Utilisateur')
        self.admin = User.objects.create_user(username='admin', email='admin@example.invalid', role='Administrateur')
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.product = Product.objects.create(name='Produit test', sku='TEST', price=10, current_stock=100)

    def stock(self, expected, product=None):
        product = product or self.product
        product.refresh_from_db()
        self.assertEqual(product.current_stock, Decimal(str(expected)))

    def sale(self, quantity=10, delivered=True, user=None):
        document = DonneeVente.objects.create(
            utilisateur=user or self.user,
            status=DonneeVente.Status.VALIDE if delivered else DonneeVente.Status.EN_ATTENTE,
        )
        ProduitDonneeVente.objects.create(donnee_vente=document, produit=self.product, quantite=quantity, prix_unitaire=10)
        return document

    def purchase(self, quantity=10):
        document = BonCommande.objects.create(utilisateur=self.user, status=BonCommande.Status.LIVRE)
        ContenuDans.objects.create(bon_commande=document, produit=self.product, quantite=quantity, prix_unitaire=10)
        return document

    def post_sale(self, lines, **fields):
        return self.client.post('/api/commandes/donnee-vente/', {
            'status': DonneeVente.Status.VALIDE, 'lignes_data': lines, **fields,
        }, format='json')

    def line(self, quantity=10, **fields):
        return {'produit': self.product.pk, 'quantite': quantity, 'prix_unitaire': 10, **fields}

    def test_ordinary_user_cannot_manage_other_accounts_or_roles(self):
        response = self.client.patch(f'/api/accounts/users/{self.other.pk}/', {'role': 'Administrateur'}, format='json')
        self.assertEqual(response.status_code, 403)
        self.assertEqual(self.client.get('/api/accounts/users/').status_code, 403)
        self.assertEqual(self.client.post('/api/accounts/roles/', {'name': 'Escalade'}, format='json').status_code, 403)
        self.other.refresh_from_db()
        self.assertEqual(self.other.role, 'Utilisateur')

    def test_profile_rejects_privilege_changes_but_accepts_personal_fields(self):
        for field, value in [('role', 'Administrateur'), ('permissions', 'user_management'), ('status', 'active')]:
            response = self.client.patch('/api/accounts/profile/', {field: value}, format='multipart')
            self.assertEqual(response.status_code, 400)
        response = self.client.patch('/api/accounts/profile/', {'first_name': 'Nouveau'}, format='multipart')
        self.assertEqual(response.status_code, 200)
        self.user.refresh_from_db()
        self.assertEqual(self.user.first_name, 'Nouveau')
        self.assertEqual(self.user.role, 'Utilisateur')

    def test_admin_can_manage_users_and_roles(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.patch(f'/api/accounts/users/{self.other.pk}/', {'role': 'Gestionnaire de Stock'}, format='json').status_code, 200)
        self.assertEqual(self.client.post('/api/accounts/roles/', {'name': 'Gestion'}, format='json').status_code, 201)
        self.assertTrue(Role.objects.filter(name='Gestion').exists())

    def test_public_registration_cannot_assign_privileges(self):
        public = APIClient()
        payload = {'email': 'new@example.invalid', 'password': 'TestPass123', 'temporaryPassword': False}
        for fields in [{'role': 'Administrateur'}, {'permissions': ['user_management']}]:
            self.assertEqual(public.post('/api/accounts/register/', {**payload, **fields}, format='json').status_code, 400)
        self.assertFalse(User.objects.filter(email=payload['email']).exists())
        response = public.post('/api/accounts/register/', payload, format='json')
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data['data']['user']['role'], 'Utilisateur')

    def test_admin_registration_can_assign_role(self):
        self.client.force_authenticate(self.admin)
        response = self.client.post('/api/accounts/register/', {
            'email': 'manager@example.invalid', 'password': 'TestPass123', 'temporaryPassword': False,
            'role': 'Gestionnaire de Stock', 'permissions': ['inventory_view'],
        }, format='json')
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data['data']['user']['role'], 'Gestionnaire de Stock')

    def test_model_role_default_is_unprivileged(self):
        self.assertEqual(User.objects.create_user(username='default').role, 'Utilisateur')

    def test_superuser_retains_account_management(self):
        self.user.is_superuser = True
        self.user.save()
        self.assertEqual(self.client.get('/api/accounts/users/').status_code, 200)

    def test_sale_cancel_redelivery_is_stock_consistent_and_idempotent(self):
        document = self.sale()
        self.stock(90)
        document.status = DonneeVente.Status.ANNULE
        document.save()
        self.stock(100)
        document.save()
        self.stock(100)
        document.status = DonneeVente.Status.VALIDE
        document.save()
        document.save()
        self.stock(90)
        self.assertEqual(MouvementStock.objects.count(), 3)

    def test_sale_delete_keeps_compensation_history(self):
        document = self.sale()
        document.delete()
        self.stock(100)
        self.assertEqual(MouvementStock.objects.count(), 2)
        self.assertEqual(MouvementStock.objects.filter(annule__isnull=False).count(), 1)

    def test_delivered_sale_line_edit_and_delete_compensate_stock(self):
        document = self.sale()
        line = document.lignes.get()
        line.quantite = 15
        line.save()
        self.stock(85)
        line.delete()
        self.stock(100)

    def test_purchase_cancel_redelivery_and_delete(self):
        document = self.purchase()
        self.stock(110)
        document.status = BonCommande.Status.ANNULE
        document.save()
        self.stock(100)
        document.status = BonCommande.Status.LIVRE
        document.save()
        self.stock(110)
        document.delete()
        self.stock(100)
        self.assertEqual(MouvementStock.objects.count(), 4)

    def test_purchase_line_edit_and_delete(self):
        document = self.purchase()
        line = document.lignes.get()
        line.quantite = 20
        line.save()
        self.stock(120)
        line.delete()
        self.stock(100)

    def test_purchase_api_validates_lines_before_writing_and_assigns_author(self):
        response = self.client.post('/api/commandes/bon-commande/', {
            'status': BonCommande.Status.LIVRE, 'utilisateur': self.other.pk,
            'lignes_data': [self.line(3), self.line(produit=99999999)],
        }, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertFalse(BonCommande.objects.exists())
        self.stock(100)
        response = self.client.post('/api/commandes/bon-commande/', {
            'status': BonCommande.Status.LIVRE, 'utilisateur': self.other.pk,
            'lignes_data': [self.line(3)],
        }, format='json')
        self.assertEqual(response.status_code, 201)
        self.assertEqual(BonCommande.objects.get().utilisateur, self.user)
        self.stock(103)

    def test_orphan_or_zero_quantity_purchase_line_is_rejected(self):
        response = self.client.post('/api/commandes/contenu-dans/', {'produit': self.product.pk}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertFalse(ContenuDans.objects.exists())

    def test_consumed_purchase_cannot_be_cancelled_partially(self):
        self.product.current_stock = 0
        self.product.save()
        document = self.purchase()
        MouvementStock.objects.create(produit=self.product, quantity=8, movement_type='OUT')
        response = self.client.patch(f'/api/commandes/bon-commande/{document.pk}/', {'status': BonCommande.Status.ANNULE}, format='json')
        self.assertEqual(response.status_code, 400)
        document.refresh_from_db()
        self.assertEqual(document.status, BonCommande.Status.LIVRE)
        self.stock(2)
        self.assertFalse(MouvementStock.objects.filter(annule__isnull=False).exists())

    def test_duplicate_sale_lines_are_checked_together(self):
        response = self.post_sale([self.line(60), self.line(60)])
        self.assertEqual(response.status_code, 400)
        self.assertFalse(DonneeVente.objects.exists())
        self.assertFalse(MouvementStock.objects.exists())
        self.stock(100)

    def test_sale_and_legacy_movement_author_are_server_assigned(self):
        response = self.post_sale([self.line()], utilisateur=self.other.pk)
        self.assertEqual(response.status_code, 201)
        self.assertEqual(DonneeVente.objects.get().utilisateur, self.user)
        response = self.client.post('/api/stock/mouvements/', {
            'id_product': self.product.pk, 'quantity': 5, 'movement_type': 'IN', 'utilisateur': self.other.pk,
        }, format='json')
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data['data']['produit'], self.product.pk)
        self.assertEqual(response.data['data']['utilisateur'], self.user.pk)
        self.stock(95)

    def test_invalid_sale_lines_do_not_persist_any_document(self):
        for line in [self.line(0), self.line(-1), self.line(prix_unitaire=-1), self.line(produit=99999999)]:
            response = self.post_sale([self.line(), line])
            self.assertEqual(response.status_code, 400)
            self.assertFalse(DonneeVente.objects.exists())
        self.stock(100)

    def test_variant_must_belong_to_product(self):
        other_product = Product.objects.create(name='Autre produit', sku='OTHER', current_stock=100)
        variant = ProduitDv.objects.create(product=other_product, nombre=100)
        response = self.post_sale([self.line(produit_dv=variant.pk)])
        self.assertEqual(response.status_code, 400)
        self.assertFalse(MouvementStock.objects.exists())

    def test_variant_shortage_rolls_back_parent_stock_and_movement(self):
        variant = ProduitDv.objects.create(product=self.product, nombre=2)
        with self.assertRaises(ValidationError):
            MouvementStock.objects.create(produit=self.product, produit_dv=variant, quantity=5, movement_type='OUT')
        self.stock(100)
        variant.refresh_from_db()
        self.assertEqual(variant.nombre, 2)
        self.assertFalse(MouvementStock.objects.exists())

    def test_stale_product_objects_cannot_overdraw_stock(self):
        first = Product.objects.get(pk=self.product.pk)
        second = Product.objects.get(pk=self.product.pk)
        MouvementStock.objects.create(produit=first, quantity=60, movement_type='OUT')
        with self.assertRaises(ValidationError):
            MouvementStock.objects.create(produit=second, quantity=60, movement_type='OUT')
        self.stock(40)
        self.assertEqual(MouvementStock.objects.count(), 1)

    def test_delivery_shortage_rolls_back_all_lines_and_status(self):
        document = self.sale(60, delivered=False)
        ProduitDonneeVente.objects.create(donnee_vente=document, produit=self.product, quantite=60, prix_unitaire=10)
        response = self.client.patch(f'/api/commandes/donnee-vente/{document.pk}/', {'status': DonneeVente.Status.VALIDE}, format='json')
        self.assertEqual(response.status_code, 400)
        self.stock(100)
        document.refresh_from_db()
        self.assertEqual(document.status, DonneeVente.Status.EN_ATTENTE)
        self.assertFalse(MouvementStock.objects.exists())

    def test_bulk_delete_requires_selection_and_only_deletes_selected_sale(self):
        first = self.sale()
        second = self.sale()
        for payload in [{}, {'ids': []}, {'ids': 'all'}, {'ids': [0]}]:
            self.assertEqual(self.client.delete('/api/commandes/donnee-vente/bulk_delete/', payload, format='json').status_code, 400)
            self.assertEqual(DonneeVente.objects.count(), 2)
        response = self.client.delete('/api/commandes/donnee-vente/bulk_delete/', {'ids': [first.pk]}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertTrue(DonneeVente.objects.filter(pk=second.pk).exists())
        self.stock(90)

    def test_bulk_delete_rejects_unauthorized_selection_without_partial_deletion(self):
        own = self.sale()
        other = self.sale(user=self.other)
        response = self.client.delete('/api/commandes/donnee-vente/bulk_delete/', {'ids': [own.pk, other.pk]}, format='json')
        self.assertEqual(response.status_code, 403)
        self.assertEqual(DonneeVente.objects.count(), 2)
        self.stock(80)
        self.assertEqual(self.client.delete(f'/api/commandes/donnee-vente/{other.pk}/').status_code, 403)

    def test_admin_can_delete_selected_other_user_sale(self):
        document = self.sale(user=self.other)
        self.client.force_authenticate(self.admin)
        response = self.client.delete('/api/commandes/donnee-vente/bulk_delete/', {'ids': [document.pk]}, format='json')
        self.assertEqual(response.status_code, 200)
        self.stock(100)

    def test_missing_legacy_product_is_rejected(self):
        response = self.client.post('/api/stock/mouvements/', {
            'id_product': 99999999, 'quantity': 5, 'movement_type': 'IN',
        }, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertFalse(MouvementStock.objects.exists())

    def test_generic_crud_calls_both_threshold_save_hooks(self):
        response = self.client.post('/api/stock/historique-seuil-stock/', {
            'produit': self.product.pk, 'ancien_seuil': 0, 'nouveau_seuil': 10,
        }, format='json')
        self.assertEqual(response.status_code, 201)
        history = HistoriqueSeuilStock.objects.get()
        self.assertEqual(history.utilisateur, self.user)
        self.client.force_authenticate(self.other)
        response = self.client.patch(f'/api/stock/historique-seuil-stock/{history.pk}/', {'nouveau_seuil': 20, 'raison': 'Correction'}, format='json')
        self.assertEqual(response.status_code, 200)
        history.refresh_from_db()
        self.assertEqual(history.utilisateur, self.other)

    def test_generated_report_create_hook_assigns_owner(self):
        response = self.client.post('/api/core/generated-reports/', {'name': 'Rapport', 'report_type': 'stock', 'format': 'pdf'}, format='json')
        self.assertEqual(response.status_code, 201)
        self.assertEqual(GeneratedReport.objects.get().utilisateur, self.user)

    def test_movement_without_date_returns_serializable_date_and_updates_once(self):
        response = self.client.post('/api/stock/mouvements/', {
            'produit': self.product.pk, 'quantity': 5, 'movement_type': 'IN',
        }, format='json')
        self.assertEqual(response.status_code, 201)
        date.fromisoformat(response.data['data']['date'])
        self.assertEqual(MouvementStock.objects.count(), 1)
        self.stock(105)

    def test_repeated_cancellation_and_cancelling_compensation_are_rejected(self):
        movement = MouvementStock.objects.create(produit=self.product, quantity=10, movement_type='IN')
        url = f'/api/stock/mouvements/{movement.pk}/annuler/'
        self.assertEqual(self.client.post(url).status_code, 200)
        self.assertEqual(self.client.post(url).status_code, 400)
        self.stock(100)
        inverse = MouvementStock.objects.get(annule=movement)
        self.assertEqual(self.client.post(f'/api/stock/mouvements/{inverse.pk}/annuler/').status_code, 400)
        self.assertEqual(MouvementStock.objects.count(), 2)

    def test_signed_adjustment_and_allocation_cancellation(self):
        adjustment = MouvementStock.objects.create(produit=self.product, quantity=-5, movement_type='ADJUSTMENT')
        cancel_movement(adjustment, self.user)
        self.stock(100)
        variant = ProduitDv.objects.create(product=self.product, nombre=0)
        allocation = MouvementStock.objects.create(produit=self.product, produit_dv=variant, quantity=10, movement_type='ALLOCATION')
        variant.refresh_from_db()
        self.assertEqual(variant.nombre, 10)
        self.stock(100)
        cancel_movement(allocation, self.user)
        variant.refresh_from_db()
        self.assertEqual(variant.nombre, 0)
        self.stock(100)

    def test_migration_links_historical_cancellation_without_changing_stock(self):
        from importlib import import_module
        from types import SimpleNamespace
        from django.apps import apps
        from django.db import connection

        movement = MouvementStock.objects.create(produit=self.product, quantity=10, movement_type='IN')
        inverse = MouvementStock.objects.create(
            produit=self.product, quantity=10, movement_type='OUT',
            reason=f'Annulation du mouvement #{movement.pk}',
        )
        migration = import_module('apps.stock.migrations.0009_mouvementstock_annule_alter_mouvementstock_date')
        migration.link_existing_cancellations(apps, SimpleNamespace(connection=connection))
        migration.link_existing_cancellations(apps, SimpleNamespace(connection=connection))
        inverse.refresh_from_db()
        self.assertEqual(inverse.annule_id, movement.pk)
        self.assertEqual(self.client.post(f'/api/stock/mouvements/{movement.pk}/annuler/').status_code, 400)
        self.stock(100)

    def test_failed_sale_line_edit_rolls_back_stock_and_line(self):
        document = self.sale()
        line = document.lignes.get()
        response = self.client.patch(f'/api/commandes/produit-dv/{line.pk}/', {'quantite': 150}, format='json')
        self.assertEqual(response.status_code, 400)
        self.stock(90)
        line.refresh_from_db()
        self.assertEqual(line.quantite, 10)
        self.assertEqual(MouvementStock.objects.count(), 1)

    def test_sale_line_cannot_be_added_to_another_users_document(self):
        document = self.sale(user=self.other)
        response = self.client.post('/api/commandes/produit-dv/', {
            'donnee_vente': document.pk, **self.line(),
        }, format='json')
        self.assertEqual(response.status_code, 403)
        line = document.lignes.get()
        self.assertEqual(self.client.delete(f'/api/commandes/produit-dv/{line.pk}/').status_code, 403)
        self.stock(90)

    def test_delivered_document_movements_cannot_be_cancelled_individually(self):
        self.sale()
        movement = MouvementStock.objects.get()
        self.assertEqual(self.client.post(f'/api/stock/mouvements/{movement.pk}/annuler/').status_code, 400)
        self.stock(90)

    def test_all_movement_types_preserve_variant_stock_on_cancellation(self):
        for kind in ['IN', 'OUT', 'RETURN', 'SCRAP', 'ADJUSTMENT']:
            with self.subTest(kind=kind):
                variant = ProduitDv.objects.create(product=self.product, nombre=20)
                movement = MouvementStock.objects.create(produit=self.product, produit_dv=variant, quantity=5, movement_type=kind)
                cancel_movement(movement, self.user)
                self.stock(100)
                variant.refresh_from_db()
                self.assertEqual(variant.nombre, 20)
                variant.delete()

    def test_oversized_pending_sale_and_duplicate_variant_are_rejected(self):
        variant = ProduitDv.objects.create(product=self.product, nombre=80)
        response = self.post_sale([self.line(1, produit_dv=variant.pk), self.line(1, produit_dv=variant.pk)])
        self.assertEqual(response.status_code, 400)
        response = self.post_sale([self.line(101)], status=DonneeVente.Status.EN_ATTENTE)
        self.assertEqual(response.status_code, 400)
        self.assertFalse(DonneeVente.objects.exists())

    def test_movement_stock_fields_cannot_be_edited_or_physically_deleted_via_api(self):
        movement = MouvementStock.objects.create(produit=self.product, quantity=10, movement_type='IN')
        url = f'/api/stock/mouvements/{movement.pk}/'
        self.assertEqual(self.client.patch(url, {'quantity': 20}, format='json').status_code, 400)
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertTrue(MouvementStock.objects.filter(pk=movement.pk).exists())
        self.stock(100)

    def test_legacy_direct_outgoing_route_is_atomic_and_returns_validation_error(self):
        response = self.client.post('/api/catalogue/produits-dv/sortie/', {'liste_sortie': [{
            'id_produit': self.product.pk,
            'panier': [{'is_direct': True, 'quantite': 60}, {'is_direct': True, 'quantite': 60}],
        }]}, format='json')
        self.assertEqual(response.status_code, 400)
        self.stock(100)
        self.assertFalse(MouvementStock.objects.exists())

    @patch('apps.stock.catalogue_views.ProduitDvViewSet._generer_pdf_mouvement')
    def test_valid_legacy_outgoing_route_uses_same_stock_rules(self, pdf):
        from rest_framework.response import Response
        pdf.return_value = Response({'ok': True})
        response = self.client.post('/api/catalogue/produits-dv/sortie/', {'liste_sortie': [{
            'id_produit': self.product.pk, 'panier': [{'is_direct': True, 'quantite': 15}],
        }]}, format='json')
        self.assertEqual(response.status_code, 200)
        self.stock(85)
