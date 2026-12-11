"""Recours à l'IA du chat : désactivé par défaut, délai, sortie invalide, quota, secret, données envoyées.
Aucun accès réseau : `requests.post` est toujours remplacé."""
import json
import os
from unittest.mock import MagicMock, patch

import requests
from django.core.cache import cache
from django.core.exceptions import ImproperlyConfigured
from django.test import SimpleTestCase, TestCase, override_settings
from pydantic import ValidationError
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.catalogue.models import Product
from apps.forecasting.assistant import llm
from config import settings as project_settings

KEY = 'SECRET-KEY-for-tests-0123456789'
UNKNOWN = 'blabla xyz'  # jamais compris par le moteur local


def gemini(text, finish='STOP'):
    answer = MagicMock()
    answer.json.return_value = {'candidates': [{'finishReason': finish, 'content': {'parts': [{'text': text}]}}]}
    return answer


def interpretation(intent, **entities):
    return gemini(json.dumps({'intent': intent, 'entities': entities}))


@override_settings(CHAT_LLM_ENABLED=True, CHAT_LLM_DAILY_LIMIT=20, CHAT_LLM_TIMEOUT=6.0)
class ChatLlmTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(username='llm-user', email='llm-user@exemple.invalid')
        self.product = Product.objects.create(name='Zorglub test', sku='LLM-1', current_stock=12, price=100)
        patcher = patch.dict(os.environ, {'CHAT_LLM_API_KEY': KEY})
        patcher.start()
        self.addCleanup(patcher.stop)

    def ask(self, message=UNKNOWN, user=None):
        client = APIClient()
        client.force_authenticate(user or self.user)
        return client.post('/api/forecasting/chat/', {'message': message}, format='json')

    def data(self, message=UNKNOWN, user=None):
        response = self.ask(message, user)
        self.assertEqual(response.status_code, 200, response.data)
        return response.data['data']

    def assert_local_help(self, data):
        self.assertEqual((data['kind'], data['understood']), ('guidance', False))
        self.assertEqual(len(data['suggestions']), 3)

    # ── Quand l'IA n'est pas appelée ──
    @override_settings(CHAT_LLM_ENABLED=False)
    def test_disabled_by_default_never_calls_the_network(self):
        with patch('requests.post', side_effect=AssertionError('network')) as post:
            self.assert_local_help(self.data())
        post.assert_not_called()

    def test_enabled_without_a_key_never_calls_the_network(self):
        with patch.dict(os.environ, {'CHAT_LLM_API_KEY': '', 'OCR_GEMINI_API_KEY': ''}), \
                patch('requests.post', side_effect=AssertionError('network')) as post:
            self.assert_local_help(self.data())
        post.assert_not_called()

    def test_ocr_key_is_the_fallback_key(self):
        with patch.dict(os.environ, {'CHAT_LLM_API_KEY': '', 'OCR_GEMINI_API_KEY': KEY}), \
                patch('requests.post', return_value=interpretation('COUNT')) as post:
            self.assertEqual(self.data()['context']['intent'], 'COUNT')
        self.assertEqual(post.call_args.kwargs['headers']['x-goog-api-key'], KEY)

    def test_not_called_when_the_local_engine_understands_or_greets(self):
        with patch('requests.post', side_effect=AssertionError('network')) as post:
            self.assertEqual(self.data('valeur du stock')['kind'], 'facts')
            self.assertEqual(self.data('bonjour')['kind'], 'guidance')
        post.assert_not_called()

    # ── Succès ──
    def test_valid_answer_is_executed_locally_and_labelled(self):
        with patch('requests.post', return_value=interpretation('STOCK', product='Zorglub test')):
            data = self.data()
        self.assertEqual((data['kind'], data['source'], data['context']['product_id']), ('facts', 'PrediStock + IA', self.product.pk))
        self.assertEqual(data['rows'][0][0], 'Zorglub test')
        self.assertIn('12', data['user_friendly_response'])

    def test_local_answers_keep_the_plain_source(self):
        self.assertEqual(self.data('stock zorglub test')['source'], 'PrediStock')

    def test_period_and_number_from_the_model_are_used(self):
        with patch('requests.post', return_value=interpretation('TOP_SALES', n=3, period='last_month', order='asc')):
            data = self.data()
        self.assertEqual((data['context']['intent'], data['source']), ('TOP_SALES', 'PrediStock + IA'))
        self.assertTrue(data['user_friendly_response'])

    # ── Ce qui part vers le modèle, et ce qui n'en revient pas ──
    def test_the_model_gets_the_question_and_the_schema_only(self):
        with patch('requests.post', return_value=interpretation('COUNT')) as post:
            self.data('zorglubbing quoi blabla ?')
        call = post.call_args
        prompt = call.kwargs['json']['contents'][0]['parts'][0]['text']
        self.assertIn('zorglubbing quoi blabla ?', prompt)
        self.assertIn('STOCK_VALUE', prompt)
        for private in ('Zorglub test', 'llm-user', 'exemple.invalid', 'LLM-1'):
            self.assertNotIn(private, prompt)
        self.assertEqual((call.kwargs['timeout'], call.kwargs['allow_redirects']), (6.0, False))
        self.assertNotIn(KEY, prompt)

    def test_question_is_truncated(self):
        with patch('requests.post', return_value=interpretation('COUNT')) as post:
            self.data('x' * 1500)
        prompt = post.call_args.kwargs['json']['contents'][0]['parts'][0]['text']
        self.assertNotIn('x' * (llm.MAX_QUESTION + 1), prompt)

    def test_the_key_is_never_returned_or_logged(self):
        failures = (requests.Timeout(f'timed out for {KEY}'), requests.ConnectionError(f'refused {KEY}'),
                    interpretation('COUNT'), gemini(f'not json {KEY}'))
        with self.assertLogs(level='DEBUG') as logs:
            for failure in failures:
                with patch('requests.post', side_effect=failure) if isinstance(failure, Exception) \
                        else patch('requests.post', return_value=failure):
                    response = self.ask()
                self.assertNotIn(KEY, json.dumps(response.data, default=str))
        self.assertNotIn(KEY, '\n'.join(logs.output))

    # ── Échecs : toujours l'aide locale, jamais d'erreur 500 ──
    def test_timeout_and_network_errors_fall_back_to_local_help(self):
        http_error = MagicMock()
        http_error.raise_for_status.side_effect = requests.HTTPError('503')
        for failure in (requests.Timeout(), requests.ConnectionError(), http_error):
            fake = patch('requests.post', side_effect=failure) if isinstance(failure, Exception) \
                else patch('requests.post', return_value=failure)
            with self.subTest(failure=type(failure).__name__), fake:
                self.assert_local_help(self.data())

    def test_invalid_output_falls_back_to_local_help(self):
        outputs = {
            'not json': gemini('je ne sais pas'),
            'unknown intent': interpretation('DROP_TABLE'),
            'help is not an intent to execute': interpretation('HELP'),
            'extra key': gemini(json.dumps({'intent': 'COUNT', 'entities': {}, 'sql': 'select 1'})),
            'extra entity': interpretation('COUNT', table='users'),
            'bad period': interpretation('SALES', period='yesterday; DROP'),
            'n out of range': interpretation('TOP_SALES', n=0),
            'not an object': gemini('[1, 2]'),
            'cut short': gemini(json.dumps({'intent': 'COUNT', 'entities': {}}), finish='MAX_TOKENS'),
            'no candidates': MagicMock(**{'json.return_value': {}}),
        }
        for label, output in outputs.items():
            with self.subTest(output=label), patch('requests.post', return_value=output):
                self.assert_local_help(self.data())

    def test_unknown_name_is_not_guessed(self):
        with patch('requests.post', return_value=interpretation('STOCK', product='Produit inexistant total')):
            self.assert_local_help(self.data())

    # ── Quota ──
    @override_settings(CHAT_LLM_DAILY_LIMIT=2)
    def test_daily_quota_per_user(self):
        other = User.objects.create_user(username='llm-other')
        with patch('requests.post', return_value=interpretation('COUNT')) as post:
            first = [self.data()['source'] for _ in range(2)]
            self.assert_local_help(self.data())          # 3e question : plafond atteint
            self.assertEqual(post.call_count, 2)
            self.assertEqual(self.data(user=other)['source'], 'PrediStock + IA')  # autre utilisateur : son propre plafond
        self.assertEqual(first, ['PrediStock + IA'] * 2)

    @override_settings(CHAT_LLM_DAILY_LIMIT=1)
    def test_failed_attempts_count_towards_the_quota(self):
        with patch('requests.post', side_effect=requests.Timeout()) as post:
            self.data()
            self.data()
        self.assertEqual(post.call_count, 1)

    @override_settings(CHAT_LLM_DAILY_LIMIT=0)
    def test_zero_limit_blocks_every_call(self):
        with patch('requests.post', side_effect=AssertionError('network')):
            self.assert_local_help(self.data())

    # ── Journal des questions non comprises ──
    def test_unknown_questions_are_logged_without_any_identity(self):
        with self.assertLogs('predistock.chat.unknown', level='INFO') as logs, \
                patch('requests.post', side_effect=requests.Timeout()):
            self.data('Blabla  XYZ Éléphant ?')
        text = '\n'.join(logs.output)
        self.assertIn('blabla xyz elephant', text)
        self.assertIn('ai=timeout', text)
        for identity in ('llm-user', 'exemple.invalid', str(self.user.pk) + ' ', 'user'):
            self.assertNotIn(identity, text.replace('predistock.chat.unknown', ''))


class InterpretationSchemaTests(SimpleTestCase):
    def test_accepts_a_minimal_and_a_full_answer(self):
        self.assertEqual(llm.Interpretation.model_validate({'intent': 'COUNT'}).entities.product, None)
        full = {'intent': 'MOVEMENTS', 'entities': {'product': 'Riz', 'period': 'month:3', 'n': 30, 'movement': 'in'}}
        self.assertEqual(llm.Interpretation.model_validate(full).entities.movement, 'in')

    def test_rejects_anything_else(self):
        for bad in ({'intent': 'COUNT', 'x': 1}, {'intent': 'HELP'}, {'entities': {}}, {'intent': 'SALES', 'entities': {'n': 999}},
                    {'intent': 'SALES', 'entities': {'period': 'month:13'}}, {'intent': 'SALES', 'entities': {'product': 'x' * 201}}):
            with self.subTest(bad=bad), self.assertRaises(ValidationError):
                llm.Interpretation.model_validate(bad)

    def test_prompt_mentions_every_intent_except_help(self):
        prompt = llm.build_prompt('question')
        for name in llm.INTENT_NAMES:
            self.assertIn(name, prompt)
        self.assertNotIn('HELP', prompt)


class SettingsValidationTests(SimpleTestCase):
    def test_invalid_values_refuse_to_start(self):
        for validator, bad in ((project_settings._chat_llm_provider, 'openai'),
                               (project_settings._chat_llm_model, 'mon modèle !'),
                               (project_settings._chat_llm_timeout, '30'), (project_settings._chat_llm_timeout, '0'),
                               (project_settings._chat_llm_timeout, 'vite'), (project_settings._chat_llm_daily_limit, '-1'),
                               (project_settings._chat_llm_daily_limit, 'beaucoup')):
            with self.subTest(validator=validator.__name__, value=bad), self.assertRaises(ImproperlyConfigured):
                validator(bad)

    def test_defaults_and_limits(self):
        self.assertEqual(project_settings._chat_llm_provider(None), 'gemini')
        self.assertEqual(project_settings._chat_llm_timeout(None), 6.0)
        self.assertEqual(project_settings._chat_llm_timeout('8'), 8.0)
        self.assertEqual(project_settings._chat_llm_daily_limit('0'), 0)
