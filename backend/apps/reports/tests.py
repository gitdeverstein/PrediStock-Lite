"""Endpoints de rapports/PDF déplacés de `core` vers `reports` : mêmes URLs, mêmes réponses."""
from types import SimpleNamespace

from django.test import TestCase
from rest_framework.test import APIClient, APIRequestFactory

from apps.accounts.models import User
from apps.catalogue.models import Product
from apps.stock.catalogue_views import ProduitDvViewSet
from apps.core.models import GeneratedReport, PDFHistorique, SystemSettings
from apps.core.pdf import build_advanced_pdf


def body(response):
    return b''.join(response.streaming_content) if response.streaming else response.content


class ReportEndpointTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='rep', email='rep@example.invalid', role='Utilisateur')
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        Product.objects.create(name='Produit rapport', sku='RPT', price=10, current_stock=5)

    def test_dynamic_products_pdf_is_generated_and_recorded(self):
        response = self.client.post('/api/core/pdf/dynamic/', {'table': 'Produits'}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Type'], 'application/pdf')
        self.assertTrue(body(response).startswith(b'%PDF'))
        report = GeneratedReport.objects.get()
        self.assertEqual((report.report_type, report.format, report.utilisateur), ('Produits', 'PDF', self.user))
        self.assertTrue(report.file)

    def test_dynamic_csv_export(self):
        response = self.client.post('/api/core/pdf/dynamic/', {'table': 'Utilisateurs', 'format': 'csv'}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response['Content-Type'].startswith('text/csv'))
        self.assertIn('Email', response.content.decode('utf-8-sig'))
        self.assertEqual(GeneratedReport.objects.get().format, 'CSV')

    def test_dynamic_csv_has_a_single_utf8_bom(self):
        """Excel needs one BOM; a second one ends up as a stray character in the first cell."""
        response = self.client.post('/api/core/pdf/dynamic/', {'table': 'Utilisateurs', 'format': 'csv'}, format='json')
        self.assertTrue(response.content.startswith(b'\xef\xbb\xbf'))
        self.assertFalse(response.content[3:].startswith(b'\xef\xbb\xbf'))
        self.assertEqual(GeneratedReport.objects.get().file.read(), response.content)

    def test_stock_movements_pdf_is_recorded_in_history(self):
        response = self.client.post('/api/core/pdf/mouvements_stock/')
        self.assertEqual(response.status_code, 200)
        self.assertTrue(body(response).startswith(b'%PDF'))
        self.assertEqual(PDFHistorique.objects.get().utilisateur, self.user)

    def test_report_endpoints_require_authentication(self):
        anonymous = APIClient()
        for method, url in (('post', '/api/core/pdf/dynamic/'), ('post', '/api/core/pdf/mouvements_stock/'),
                            ('get', '/api/core/generated-reports/'), ('get', '/api/core/pdf-historique/')):
            self.assertIn(getattr(anonymous, method)(url).status_code, (401, 403), url)

    def test_generated_reports_are_private_to_their_owner(self):
        other = User.objects.create_user(username='rep2', email='rep2@example.invalid', role='Utilisateur')
        GeneratedReport.objects.create(name='Autre', report_type='x', format='PDF', utilisateur=other)
        response = self.client.get('/api/core/generated-reports/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['data'], [])


class SharedPdfBuilderTests(TestCase):
    def test_builder_returns_a_rewound_pdf_buffer(self):
        buffer = build_advanced_pdf([['A', 'B'], [1, 2]], {'titre': 'Test'})
        self.assertEqual(buffer.read(4), b'%PDF')

    def test_catalogue_movement_report_uses_the_shared_builder(self):
        """`catalogue` n'importe plus `PDFGeneratorViewSet` : il appelle `apps.core.pdf`."""
        user = User.objects.create_user(username='cat', email='cat@example.invalid', role='Utilisateur')
        request = APIRequestFactory().post('/api/catalogue/produits-dv/')
        request.user = user
        movement = SimpleNamespace(produit=SimpleNamespace(name='Riz'), quantity=3, timestamp=None,
                                   referrence='REF', utilisateur=user)
        response = ProduitDvViewSet()._generer_pdf_mouvement([movement], 'OUT', request)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['data']['filename'].startswith('bon_de_sortie_de_stock_'))

class PdfBrandingTests(TestCase):
    """Le nom de l'entreprise et le nom du système (Paramètres) figurent sur les rapports PDF."""
    def setUp(self):
        self.user = User.objects.create_user(username='brand', email='brand@example.invalid', role='Utilisateur')
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        Product.objects.create(name='Produit marque', sku='BRD', price=10, current_stock=5)

    def pdf_text(self, response):
        import fitz
        with fitz.open(stream=body(response), filetype='pdf') as document:
            return ''.join(page.get_text() for page in document)

    def test_dynamic_pdf_shows_company_and_system_names(self):
        SystemSettings.objects.update_or_create(pk=1, defaults={'company_name': 'Société <Démo> & Cie', 'system_name': 'Démo Analytics'})
        response = self.client.post('/api/core/pdf/dynamic/', {'table': 'Produits'}, format='json')
        self.assertEqual(response.status_code, 200)
        text = self.pdf_text(response)
        self.assertIn('Société <Démo> & Cie', text)
        self.assertIn('Démo Analytics', text)

    def test_defaults_apply_without_saved_settings(self):
        response = self.client.post('/api/core/pdf/dynamic/', {'table': 'Produits'}, format='json')
        self.assertIn('PrediStock Analytics', self.pdf_text(response))
