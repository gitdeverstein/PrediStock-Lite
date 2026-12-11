import base64
from decimal import Decimal
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import fitz
from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase

from apps.catalogue.models import Product
from apps.core.jobs import execute_job
from apps.core.models import BackgroundJob
from apps.stock.models import HistoriqueInventaire, Inventaire
from apps.stock.ocr.providers import _ocr_page_vision
from apps.stock.ocr.workflow import confirm_draft


GEMINI_ENV = {'OCR_PROVIDER': 'gemini', 'OCR_GEMINI_API_KEY': 'fake-test-key'}
GEMINI_RESPONSE = {'candidates': [{'finishReason': 'STOP', 'content': {'parts': [
    {'thought': True, 'text': 'Ignored'},
    {'text': '[{"produit":"Riz fictif","qte":12}]'},
]}}]}


class OcrProviderTests(SimpleTestCase):
    @patch.dict('os.environ', {**GEMINI_ENV, 'OCR_GEMINI_MODEL': 'test-model'}, clear=True)
    @patch('apps.stock.ocr.providers._http_post', return_value=GEMINI_RESPONSE)
    def test_gemini_sends_inline_image_and_normalizes_response(self, post):
        rows = _ocr_page_vision(b'fake-image', 'image/jpeg')
        self.assertEqual(rows, [{'id_inventaire': None, 'produit_mere': 'Riz fictif',
                                 'designation': '', 'qte_physique': 12}])
        url, headers, payload = post.call_args.args
        self.assertEqual(url, 'https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent')
        self.assertEqual(headers['x-goog-api-key'], 'fake-test-key')
        blob = payload['contents'][0]['parts'][0]['inlineData']
        self.assertEqual(blob['mimeType'], 'image/jpeg')
        self.assertEqual(base64.b64decode(blob['data']), b'fake-image')
        self.assertEqual(payload['generationConfig']['responseMimeType'], 'application/json')

    @patch.dict('os.environ', {'OCR_PROVIDER': 'gemini', 'MISTRAL_API_KEY': 'not-used'}, clear=True)
    @patch('apps.stock.ocr.providers._http_post')
    def test_missing_gemini_key_never_falls_back(self, post):
        with self.assertRaisesRegex(EnvironmentError, 'OCR_GEMINI_API_KEY'):
            _ocr_page_vision(b'fake-image')
        post.assert_not_called()

    @patch.dict('os.environ', {**GEMINI_ENV, 'MISTRAL_API_KEY': 'not-used'}, clear=True)
    @patch('apps.stock.ocr.providers._http_post')
    def test_rejects_invalid_or_truncated_responses_without_fallback(self, post):
        for response in ({}, {'candidates': [{'finishReason': 'MAX_TOKENS'}]},
                         {'candidates': [{'finishReason': 'STOP', 'content': {'parts': [{'text': '[1]'}]}}]}):
            with self.subTest(response=response):
                post.reset_mock()
                post.return_value = response
                with self.assertRaisesRegex(RuntimeError, 'réponse OCR'):
                    _ocr_page_vision(b'fake-image')
                post.assert_called_once()

    @patch.dict('os.environ', {
        'OCR_GEMINI_API_KEY': 'not-used', 'MISTRAL_API_KEY': 'fake', 'ANTHROPIC_API_KEY': 'fake',
    }, clear=True)
    @patch('apps.stock.ocr.providers._ocr_with_site_config', return_value=None)  # pas d'IA configurée dans le site
    @patch('apps.stock.ocr.providers._ocr_with_claude', return_value=[])
    @patch('apps.stock.ocr.providers._ocr_with_mistral', side_effect=RuntimeError('HTTP 503'))
    def test_auto_preserves_the_previous_provider_order(self, mistral, anthropic, site):
        self.assertEqual(_ocr_page_vision(b'fake-image'), [])
        mistral.assert_called_once_with(b'fake-image', 'image/png')
        anthropic.assert_called_once_with(b'fake-image', 'image/png')


class GeminiOcrWorkflowTests(TestCase):
    @patch.dict('os.environ', GEMINI_ENV, clear=False)
    @patch('apps.stock.ocr.providers._http_post', return_value=GEMINI_RESPONSE)
    def test_scanned_pdf_brouillon_is_applied_only_on_confirmation(self, post):
        user = get_user_model().objects.create_user(username='ocr-test')
        product = Product.objects.create(name='Riz fictif', sku='OCR-TEST', current_stock=100)
        history = HistoriqueInventaire.objects.create(utilisateur=user)

        with TemporaryDirectory() as folder, fitz.open() as scanned:
            file = Path(folder) / 'scan.pdf'
            # Make an image-only PDF rather than bypassing the PDF extraction path.
            with fitz.open() as source:
                source_page = source.new_page(width=150, height=80)
                source_page.insert_text((10, 25), 'Riz fictif 12')
                page = scanned.new_page(width=150, height=80)
                page.insert_image(page.rect, pixmap=source_page.get_pixmap())
                self.assertFalse(page.get_text().strip())
            scanned.save(str(file))
            job = BackgroundJob.objects.create(kind='ocr', owner=user, params={
                'file_path': str(file), 'historique_id': history.pk,
            })
            execute_job(job.pk)

        post.assert_called_once()
        job.refresh_from_db()
        self.assertEqual(job.status, 'NEEDS_REVIEW', job.error)
        proposal, = job.result['proposals']
        self.assertEqual(proposal['product_id'], product.pk)
        self.assertEqual(Decimal(proposal['quantity']), 12)
        self.assertFalse(Inventaire.objects.exists())

        confirm_draft(job, [{'index': 0, 'product_id': product.pk, 'quantity': '12'}], user)
        job.refresh_from_db()
        product.refresh_from_db()
        self.assertEqual(job.status, 'DONE')
        self.assertEqual(Inventaire.objects.get().quantite_phy, 12)
        self.assertEqual(product.current_stock, 100)