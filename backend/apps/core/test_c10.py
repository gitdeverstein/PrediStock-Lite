"""Credit payment transitions must persist with partial model writes and API updates."""
from datetime import timedelta
from decimal import Decimal

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.commandes.models import DonneeVente


class CreditPaymentTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='c10', password='TestPass123')
        self.sale = DonneeVente.objects.create(
            utilisateur=self.user, type_vente=DonneeVente.TypeVente.CREDIT,
            status=DonneeVente.Status.VALIDE, montant_total=Decimal('100.00'),
            montant_paye=Decimal('0.00'), delai_paiement=timezone.now() - timedelta(days=1),
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_partial_model_writes_persist_payment_transitions(self):
        self.sale.montant_paye = Decimal('40.00')
        self.sale.save(update_fields=['montant_paye'])
        self.sale.refresh_from_db()
        self.assertEqual(self.sale.statut_paiement, DonneeVente.PaymentStatus.PARTIEL)

        self.sale.montant_paye = Decimal('100.00')
        self.sale.save(update_fields=['montant_paye'])
        self.sale.refresh_from_db()
        self.assertEqual(self.sale.statut_paiement, DonneeVente.PaymentStatus.PAYE)
        self.assertEqual(self.sale.status, DonneeVente.Status.VALIDE)

        self.sale.status = DonneeVente.Status.ANNULE
        self.sale.save(update_fields=['status'])
        self.sale.refresh_from_db()
        self.assertEqual(self.sale.statut_paiement, DonneeVente.PaymentStatus.ANNULE)

    def test_api_rejects_negative_payment_as_client_error(self):
        response = self.client.patch(f'/api/commandes/donnee-vente/{self.sale.pk}/',
            {'montant_paye': '-1.00'}, format='json')
        self.assertEqual(response.status_code, 400)
        self.sale.refresh_from_db()
        self.assertEqual(self.sale.montant_paye, Decimal('0.00'))
        self.assertEqual(self.sale.statut_paiement, DonneeVente.PaymentStatus.NON_PAYE)

    def test_overdue_credit_paid_through_api_remains_delivered(self):
        response = self.client.patch(f'/api/commandes/donnee-vente/{self.sale.pk}/',
            {'montant_paye': '100.00', 'statut_paiement': 'Non payé'}, format='json')
        self.assertEqual(response.status_code, 200)
        self.sale.refresh_from_db()
        self.assertEqual(self.sale.statut_paiement, DonneeVente.PaymentStatus.PAYE)
        self.assertEqual(self.sale.status, DonneeVente.Status.VALIDE)
