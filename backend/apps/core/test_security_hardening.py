from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework.test import APIClient

from apps.commandes.models import DonneeVente, Remboursement
from apps.forecasting.models import DataImport
from apps.forecasting.models import Recommandation, Prediction
from apps.notifications.models import Alerte
from apps.catalogue.models import Product
from datetime import date, timedelta
from django.utils import timezone
from rest_framework.authtoken.models import Token
from django.test import override_settings


class SecurityHardeningTests(TestCase):
    def setUp(self):
        cache.clear()
        User = get_user_model()
        self.owner = User.objects.create_user(username='sec-owner', email='owner@example.invalid', password='owner-long-password', role='Utilisateur')
        self.other = User.objects.create_user(username='sec-other', email='other@example.invalid', password='other-long-password', role='Utilisateur')
        self.admin = User.objects.create_user(username='sec-admin', email='admin@example.invalid', password='admin-long-password', role='Administrateur')
        self.client = APIClient()

    def test_import_owner_isolation_and_admin_access(self):
        item = DataImport.objects.create(name='security-import', target_table='generer', file_uploaded=SimpleUploadedFile('test.csv', b'a,b\n1,2'), uploaded_by=self.owner)
        self.client.force_authenticate(self.other)
        self.assertFalse(any(row['id'] == item.pk for row in self.client.get('/api/forecasting/data-import/').data))
        self.assertEqual(self.client.get(f'/api/forecasting/data-import/{item.pk}/').status_code, 404)
        self.assertEqual(self.client.delete(f'/api/forecasting/data-import/{item.pk}/').status_code, 404)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.get(f'/api/forecasting/data-import/{item.pk}/').status_code, 200)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get(f'/api/forecasting/data-import/{item.pk}/').status_code, 200)

    @override_settings(DOCUMENT_READ_POLICY='owner')
    def test_refund_owner_and_source_reassignment(self):
        sale = DonneeVente.objects.create(utilisateur=self.owner, numero_vente='SEC-OWN')
        other_sale = DonneeVente.objects.create(utilisateur=self.other, numero_vente='SEC-OTHER')
        refund = Remboursement.objects.create(source_type='Vente', source_id=sale.pk, montant=10)
        orphan = Remboursement.objects.create(source_type='Retour', montant=1)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(f'/api/commandes/remboursements/{refund.pk}/').status_code, 404)
        self.assertEqual(self.client.patch(f'/api/commandes/remboursements/{refund.pk}/', {'montant': 99}, format='json').status_code, 404)
        self.assertEqual(self.client.post('/api/commandes/remboursements/', {'source_type': 'Vente', 'source_id': sale.pk, 'montant': 1}, format='json').status_code, 403)
        self.assertEqual(self.client.get(f'/api/commandes/remboursements/{orphan.pk}/').status_code, 404)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.post('/api/commandes/remboursements/', {'source_type': 'Vente', 'source_id': sale.pk, 'montant': 1}, format='json').status_code, 201)
        self.assertEqual(self.client.patch(f'/api/commandes/remboursements/{refund.pk}/', {'source_id': other_sale.pk}, format='json').status_code, 403)
        self.assertEqual(self.client.patch(f'/api/commandes/remboursements/{refund.pk}/', {'montant': 12}, format='json').status_code, 200)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get(f'/api/commandes/remboursements/{orphan.pk}/').status_code, 200)

    @override_settings(DOCUMENT_READ_POLICY='shared')
    def test_shared_refunds_are_readable_but_only_owner_writes(self):
        sale = DonneeVente.objects.create(utilisateur=self.owner, numero_vente='SEC-SHARED')
        other_sale = DonneeVente.objects.create(utilisateur=self.other, numero_vente='SEC-SHARED-OTHER')
        refund = Remboursement.objects.create(source_type='Vente', source_id=sale.pk, montant=10)
        orphan = Remboursement.objects.create(source_type='Retour', montant=1)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(f'/api/commandes/remboursements/{refund.pk}/').status_code, 200)
        self.assertEqual(self.client.get(f'/api/commandes/remboursements/{orphan.pk}/').status_code, 200)
        self.assertEqual(self.client.patch(f'/api/commandes/remboursements/{refund.pk}/', {'montant': 99}, format='json').status_code, 403)
        self.assertEqual(self.client.post('/api/commandes/remboursements/', {'source_type': 'Vente', 'source_id': sale.pk, 'montant': 1}, format='json').status_code, 403)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.patch(f'/api/commandes/remboursements/{refund.pk}/', {'source_id': other_sale.pk}, format='json').status_code, 403)
        self.assertEqual(self.client.patch(f'/api/commandes/remboursements/{refund.pk}/', {'montant': 12}, format='json').status_code, 200)

    def test_password_validation(self):
        weak = self.client.post('/api/accounts/register/', {'email': 'weak@example.invalid', 'password': '1', 'temporaryPassword': False}, format='json')
        self.assertEqual(weak.status_code, 400)
        strong = self.client.post('/api/accounts/register/', {'email': 'strong@example.invalid', 'password': 'A-secure-long-password-493', 'temporaryPassword': False}, format='json')
        self.assertEqual(strong.status_code, 201)

    def test_login_is_rate_limited(self):
        for _ in range(10):
            self.assertEqual(self.client.post('/api/accounts/login/', {'email': 'nobody@example.invalid', 'password': 'wrong'}, format='json').status_code, 401)
        self.assertEqual(self.client.post('/api/accounts/login/', {'email': 'nobody@example.invalid', 'password': 'wrong'}, format='json').status_code, 429)

    def test_token_endpoint_shares_account_limit(self):
        for _ in range(10):
            self.client.post('/api/accounts/login/', {'email': 'nobody@example.invalid', 'password': 'wrong'}, format='json')
        self.assertEqual(self.client.post('/api/accounts/token/', {'username': 'nobody@example.invalid', 'password': 'wrong'}, format='json').status_code, 429)

    def test_expensive_endpoints_are_rate_limited(self):
        self.client.force_authenticate(self.owner)
        for _ in range(20):
            self.assertEqual(self.client.post('/api/forecasting/predict/', {'horizon': 0}, format='json').status_code, 400)
        self.assertEqual(self.client.post('/api/forecasting/predict/', {'horizon': 0}, format='json').status_code, 429)

    def test_expired_tokens_cannot_authenticate_and_login_rotates_them(self):
        token = Token.objects.create(user=self.owner)
        previous_key = token.key
        Token.objects.filter(pk=token.pk).update(created=timezone.now() - timedelta(days=8))
        self.client.credentials(HTTP_AUTHORIZATION=f'Token {token.key}')
        self.assertEqual(self.client.get('/api/accounts/profile/').status_code, 401)
        self.client.credentials()
        self.assertEqual(self.client.post('/api/accounts/login/', {'email': self.owner.email, 'password': 'owner-long-password'}, format='json').status_code, 200)
        self.assertNotEqual(previous_key, self.client.cookies['auth_token'].value)
        self.assertEqual(Token.objects.get(user=self.owner).key, self.client.cookies['auth_token'].value)

    def test_expired_native_token_is_rotated(self):
        token = Token.objects.create(user=self.owner)
        previous_key = token.key
        Token.objects.filter(pk=token.pk).update(created=timezone.now() - timedelta(days=8))
        response = self.client.post('/api/accounts/token/', {'username': self.owner.username, 'password': 'owner-long-password'}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertNotEqual(response.data['token'], previous_key)

    def test_availability_is_administrator_only(self):
        self.assertEqual(self.client.post('/api/accounts/check-availability/', {'email': self.owner.email}, format='json').status_code, 401)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.post('/api/accounts/check-availability/', {'email': self.owner.email}, format='json').status_code, 403)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.post('/api/accounts/check-availability/', {'email': self.owner.email}, format='json').status_code, 400)

    def test_bulk_operations_require_admin_and_explicit_selection(self):
        self.client.force_authenticate(self.other)
        for url in ['/api/forecasting/predictions/bulk_delete/', '/api/notifications/alertes/bulk_delete/']:
            self.assertEqual(self.client.delete(url, {'ids': [1]}, format='json').status_code, 403)
        self.client.force_authenticate(self.admin)
        for url in ['/api/forecasting/predictions/bulk_delete/', '/api/notifications/alertes/bulk_delete/']:
            self.assertEqual(self.client.delete(url, {}, format='json').status_code, 400)
        alert = Alerte.objects.create()
        other_alert = Alerte.objects.create()
        self.assertEqual(self.client.delete('/api/notifications/alertes/bulk_delete/', {'ids': [alert.pk, 999999]}, format='json').status_code, 400)
        self.assertTrue(Alerte.objects.filter(pk=alert.pk).exists())
        self.assertEqual(self.client.delete('/api/notifications/alertes/bulk_delete/', {'ids': [alert.pk]}, format='json').status_code, 200)
        self.assertFalse(Alerte.objects.filter(pk=alert.pk).exists())
        self.assertTrue(Alerte.objects.filter(pk=other_alert.pk).exists())
        product = Product.objects.create(name='Test prévision', sku='SEC-P')
        first = Prediction.objects.create(product=product, date_prediction=date(2026, 1, 1), horizon=1, modele_utilise='test')
        second = Prediction.objects.create(product=product, date_prediction=date(2026, 1, 2), horizon=1, modele_utilise='test')
        self.assertEqual(self.client.delete('/api/forecasting/predictions/bulk_delete/', {'ids': [first.pk, 999999]}, format='json').status_code, 400)
        self.assertTrue(Prediction.objects.filter(pk=first.pk).exists())
        self.assertEqual(self.client.delete('/api/forecasting/predictions/bulk_delete/', {'ids': [first.pk]}, format='json').status_code, 200)
        self.assertTrue(Prediction.objects.filter(pk=second.pk).exists())

    @override_settings(DEBUG=True)
    def test_private_import_download_and_direct_media_blocked(self):
        item = DataImport.objects.create(name='private-import', target_table='generer', file_uploaded=SimpleUploadedFile('test.csv', b'a,b\n1,2'), uploaded_by=self.owner)
        path = item.file_uploaded.url
        self.assertEqual(self.client.get(path).status_code, 404)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(f'/api/forecasting/data-import/{item.pk}/download/').status_code, 404)
        self.client.force_authenticate(self.owner)
        response = self.client.get(f'/api/forecasting/data-import/{item.pk}/download/')
        self.assertEqual(response.status_code, 200)
        self.assertIn('attachment', response['Content-Disposition'])
        response.close()

    def test_file_permissions_validation_and_private_media(self):
        import fitz
        recommendation = Recommandation.objects.create()
        url = f'/api/forecasting/recommandations/{recommendation.pk}/upload-file/'
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.post(url, {'file': SimpleUploadedFile('x.pdf', b'%PDF-1.4\n')}, format='multipart').status_code, 403)
        self.assertEqual(self.client.patch(f'/api/forecasting/recommandations/{recommendation.pk}/', {'donnee_appui': SimpleUploadedFile('x.pdf', b'%PDF-1.4\n')}, format='multipart').status_code, 403)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.post(url, {'file': SimpleUploadedFile('x.pdf', b'not a PDF')}, format='multipart').status_code, 400)
        with fitz.open() as document:
            document.new_page()
            valid_pdf = document.tobytes()
        response = self.client.post(url, {'file': SimpleUploadedFile('x.pdf', valid_pdf)}, format='multipart')
        self.assertEqual(response.status_code, 200)
        recommendation.refresh_from_db()
        self.assertEqual(self.client.get(recommendation.donnee_appui.url).status_code, 404)
        response = self.client.get(f'/api/forecasting/recommandations/{recommendation.pk}/download-file/')
        self.assertEqual(response.status_code, 200)
        response.close()
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(f'/api/forecasting/recommandations/{recommendation.pk}/download-file/').status_code, 403)

    @override_settings(CORS_ALLOWED_ORIGINS=['https://front.example.invalid'])
    def test_csrf_header_allowed_and_csp_report_only(self):
        response = self.client.options('/api/accounts/login/', HTTP_ORIGIN='https://front.example.invalid', HTTP_ACCESS_CONTROL_REQUEST_METHOD='POST', HTTP_ACCESS_CONTROL_REQUEST_HEADERS='content-type,x-csrftoken')
        self.assertIn('x-csrftoken', response['access-control-allow-headers'].lower())
        rejected = self.client.options('/api/accounts/login/', HTTP_ORIGIN='https://untrusted.invalid', HTTP_ACCESS_CONTROL_REQUEST_METHOD='POST')
        self.assertNotIn('access-control-allow-origin', rejected)
        self.assertIn('Content-Security-Policy-Report-Only', self.client.get('/api/accounts/csrf/'))

    def test_import_file_columns_are_checked_against_the_target_table(self):
        from apps.forecasting.serializers import DataImportSerializer
        from rest_framework.exceptions import ValidationError
        serializer = DataImportSerializer(data={'target_table': 'generer'})
        accepted = SimpleUploadedFile('empty.csv', b'type,date,produit,qty\n')
        self.assertIs(serializer.validate_file_uploaded(accepted), accepted)
        with self.assertRaisesMessage(ValidationError, 'format attendu'):
            serializer.validate_file_uploaded(SimpleUploadedFile('wrong.csv', b'foo,bar\n1,2\n'))

    def test_import_size_and_archive_expansion_are_bounded(self):
        from apps.forecasting.serializers import DataImportSerializer
        from rest_framework.exceptions import ValidationError
        from io import BytesIO
        import zipfile
        too_large = SimpleUploadedFile('large.csv', b'x' * (10 * 1024 * 1024 + 1))
        with self.assertRaises(ValidationError):
            DataImportSerializer().validate_file_uploaded(too_large)
        raw = BytesIO()
        with zipfile.ZipFile(raw, 'w', zipfile.ZIP_DEFLATED) as archive:
            for i in range(1001):
                archive.writestr(f'{i}.txt', b'x')
        with self.assertRaises(ValidationError):
            DataImportSerializer().validate_file_uploaded(SimpleUploadedFile('archive.xlsx', raw.getvalue()))
