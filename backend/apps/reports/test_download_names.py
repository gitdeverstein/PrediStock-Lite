"""Nom des fichiers PDF et CSV : en-tête `Content-Disposition` et fichiers enregistrés."""
import shutil
import tempfile
from datetime import date, timedelta
from pathlib import Path

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.catalogue.models import Product
from apps.core.models import BackgroundJob, GeneratedReport, PDFHistorique
from apps.dataimport.jobs import KIND

DYNAMIC = '/api/core/pdf/dynamic/'


def stamp(day=None):
    return (day or date.today()).strftime('%d_%m_%Y')


class DownloadNameCase(TestCase):
    def setUp(self):
        media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, media, ignore_errors=True)
        override = override_settings(MEDIA_ROOT=media)
        override.enable()
        self.addCleanup(override.disable)
        self.media = Path(media)
        self.user = User.objects.create_user(username='nom', email='nom@example.invalid', role='Administrateur')
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.product = Product.objects.create(name='Riz', sku='NOM', price=10, current_stock=50)

    def export(self, **data):
        response = self.client.post(DYNAMIC, {'table': 'Produits', **data}, format='json')
        self.assertEqual(response.status_code, 200)
        if response.streaming:
            b''.join(response.streaming_content)
        return response


class ReportNameTests(DownloadNameCase):
    def test_pdf_and_csv_are_named_after_the_title_shown_on_screen(self):
        for export_format in ('pdf', 'csv'):
            with self.subTest(export_format=export_format):
                response = self.export(titre='Entrées de stock', format=export_format)
                expected = f'entrees_de_stock_{stamp()}.{export_format}'
                self.assertEqual(response['Content-Disposition'], f'attachment; filename="{expected}"')
                report = GeneratedReport.objects.filter(format=export_format.upper()).get()
                self.assertEqual(Path(report.file.name).name, expected)

    def test_two_reports_of_the_same_day_keep_their_own_file(self):
        self.export(titre='Inventaire')
        self.export(titre='Inventaire')
        files = [report.file for report in GeneratedReport.objects.all()]
        self.assertEqual(len({file.name for file in files}), 2)
        for file in files:
            self.assertEqual(Path(file.name).name, f'inventaire_{stamp()}.pdf')
            self.assertTrue((self.media / file.name).is_file())

    def test_a_hostile_title_cannot_escape_the_header_or_the_folder(self):
        response = self.export(titre='../../x"\r\nSet-Cookie: a=1\\', format='csv')
        name = f'x_set_cookie_a_1_{stamp()}.csv'
        self.assertEqual(response['Content-Disposition'], f'attachment; filename="{name}"')
        stored = Path(GeneratedReport.objects.get().file.name)
        self.assertEqual((stored.parts[0], stored.name), ('generated_reports', name))
        self.assertEqual(len(stored.parts), 3)

    def test_the_date_is_the_one_of_the_user(self):
        tomorrow = date.today() + timedelta(days=1)
        response = self.export(titre='Inventaire', date=tomorrow.isoformat())
        self.assertIn(f'inventaire_{stamp(tomorrow)}.pdf', response['Content-Disposition'])

    def test_without_a_title_the_server_uses_its_own(self):
        response = self.export()
        self.assertIn(f'catalogue_des_produits_{stamp()}.pdf', response['Content-Disposition'])

    def test_a_long_title_still_fits_in_the_file_field(self):
        self.export(titre='inventaire ' * 40)
        report = GeneratedReport.objects.get()
        self.assertLessEqual(len(report.file.name), 100)
        self.assertTrue((self.media / report.file.name).is_file())

    def test_the_stock_movement_report_follows_the_same_rule(self):
        response = self.client.post('/api/core/pdf/mouvements_stock/')
        b''.join(response.streaming_content)
        name = f'mouvements_de_stock_{stamp()}.pdf'
        self.assertEqual(response['Content-Disposition'], f'attachment; filename="{name}"')
        self.assertEqual(PDFHistorique.objects.get().titre, name)


class VoucherNameTests(DownloadNameCase):
    def move(self, direction, query=''):
        key, quantity = ('liste_inserer', 'nombre') if direction == 'entree' else ('liste_sortie', 'quantite')
        response = self.client.post(f'/api/catalogue/produits-dv/{direction}/{query}', {key: [{
            'id_produit': self.product.pk, 'panier': [{'is_direct': True, quantity: 1}],
        }]}, format='json')
        self.assertEqual(response.status_code, 200)
        return response.data['data']

    def test_vouchers_are_named_and_never_overwritten(self):
        for direction, expected in (('entree', 'bon_d_entree_de_stock'), ('sortie', 'bon_de_sortie_de_stock')):
            with self.subTest(direction=direction):
                first, second = self.move(direction), self.move(direction)
                self.assertEqual(first['filename'], f'{expected}_{stamp()}.pdf')
                self.assertEqual(second['filename'], first['filename'])
                self.assertNotEqual(second['url'], first['url'])
                for voucher in (first, second):
                    path = self.media / voucher['url'].split('/media/', 1)[1]
                    self.assertEqual(path.name, voucher['filename'])
                    self.assertTrue(path.is_file())

    def test_a_voucher_follows_the_language_and_date_of_the_screen(self):
        yesterday = date.today() - timedelta(days=1)
        voucher = self.move('sortie', f'?titre=Stock+exit+voucher&date={yesterday.isoformat()}')
        self.assertEqual(voucher['filename'], f'stock_exit_voucher_{stamp(yesterday)}.pdf')


class SkippedItemsNameTests(DownloadNameCase):
    def test_skipped_items_csv_is_named(self):
        job = BackgroundJob.objects.create(owner=self.user, kind=KIND, status='DONE', result={'skipped': []})
        for query, name in (('', 'elements_ignores'), ('?titre=Skipped+items', 'skipped_items')):
            with self.subTest(query=query):
                response = self.client.get(f'/api/core/data-import/status/{job.pk}/skipped/{query}')
                self.assertEqual(response['Content-Disposition'], f'attachment; filename="{name}_{stamp()}.csv"')
