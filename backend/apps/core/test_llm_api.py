"""Lot (c) : API d'administration de la configuration IA. Aucun appel réseau (fournisseurs simulés)."""
import datetime
import json
from unittest.mock import MagicMock, patch

import requests
from cryptography.fernet import Fernet
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.core.llm import crypto, service
from apps.core.llm.models import LLMConfig, LLMUsage
from apps.core.throttling import LLMConfigThrottle

BASE = '/api/core/llm/'
KEY = 'AIzaSyFAKE_API_KEY_for_tests_0123456789'
TWO = ('gemini-a', 'gemini-b')


def listing(*names):
    response = MagicMock(status_code=200, content=b'{}')
    response.json.return_value = {'models': [{'name': f'models/{n}', 'supportedGenerationMethods': ['generateContent']}
                                             for n in names]}
    return response


def failing(status):
    response = MagicMock(status_code=status, content=b'{}')
    response.json.return_value = {}
    return response


@override_settings(LLM_CONFIG_ENCRYPTION_KEY=Fernet.generate_key().decode())
class LlmApiTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create_user(username='api-admin', email='api-admin@exemple.invalid', role='Administrateur')
        cls.simple = User.objects.create_user(username='api-simple', email='api-simple@exemple.invalid')

    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def data(self, response, status=200):
        self.assertEqual(response.status_code, status, getattr(response, 'data', None))
        return response.data['data']

    def save(self, *names, provider='gemini'):
        with patch('requests.get', return_value=listing(*names)) as get:
            response = self.client.post(f'{BASE}config/key/', {'provider': provider, 'api_key': KEY}, format='json')
        return response, get

    # ── Droits ──
    def test_anonymous_is_refused_everywhere(self):
        anonymous = APIClient()
        for method, path in (('get', 'config/'), ('post', 'config/key/'), ('delete', 'config/key/'),
                             ('post', 'config/refresh/'), ('put', 'config/chat/'),
                             ('put', 'config/assignment/'), ('delete', 'config/assignment/ocr/'),
                             ('post', 'config/probe-vision/'), ('get', 'usage/'), ('get', 'status/')):
            with self.subTest(path=path, method=method):
                self.assertEqual(getattr(anonymous, method)(BASE + path, {}, format='json').status_code, 401)

    def test_non_admin_is_refused_everywhere_except_status(self):
        self.client.force_authenticate(self.simple)
        for method, path in (('get', 'config/'), ('post', 'config/key/'), ('delete', 'config/key/'),
                             ('post', 'config/refresh/'), ('put', 'config/chat/'),
                             ('put', 'config/assignment/'), ('delete', 'config/assignment/ocr/'),
                             ('post', 'config/probe-vision/'), ('get', 'usage/')):
            with self.subTest(path=path, method=method), patch('requests.get', side_effect=AssertionError('network')):
                self.assertEqual(getattr(self.client, method)(BASE + path, {}, format='json').status_code, 403)
        self.assertEqual(self.data(self.client.get(BASE + 'status/')), {'configured': False})

    def test_non_admin_cannot_change_anything(self):
        self.save(*TWO)
        self.client.force_authenticate(self.simple)
        self.client.put(BASE + 'config/assignment/', {'model': 'gemini-b', 'feature': 'chat'}, format='json')
        self.client.delete(BASE + 'config/key/')
        self.assertEqual((LLMConfig.load().selected_model, LLMConfig.objects.count()), ('', 1))

    def test_status_only_says_whether_an_ai_is_ready(self):
        self.save(*TWO)
        self.client.force_authenticate(self.simple)
        self.assertEqual(self.data(self.client.get(BASE + 'status/')), {'configured': False})  # aucun modèle choisi
        self.client.force_authenticate(self.admin)
        self.client.put(BASE + 'config/assignment/', {'model': 'gemini-a', 'feature': 'chat'}, format='json')
        self.client.force_authenticate(self.simple)
        body = self.client.get(BASE + 'status/').data['data']
        self.assertEqual(body, {'configured': True})
        self.assertNotIn('gemini', json.dumps(self.client.get(BASE + 'status/').data))

    # ── Lecture ──
    def test_config_when_nothing_is_saved(self):
        data = self.data(self.client.get(BASE + 'config/'))
        self.assertFalse(data['configured'])
        self.assertTrue(data['encryption_available'])
        self.assertEqual([p['id'] for p in data['providers']], ['gemini', 'anthropic', 'mistral', 'openai'])
        self.assertIn({'prefix': 'sk-ant-', 'provider': 'anthropic'}, data['provider_hints'])

    # ── Saisie de la clé ──
    def test_saving_a_key_detects_models_and_masks_the_key(self):
        response, get = self.save(*TWO)
        data = self.data(response)
        self.assertEqual((data['provider'], data['key_hint'], data['assignments']['chat'], data['single_model']),
                         ('gemini', '…6789', None, False))
        self.assertFalse({'selected_model', 'selection_lost'} & set(data))  # anciens champs retirés
        self.assertEqual([m['id'] for m in data['models']], list(TWO))
        self.assertEqual(get.call_args.kwargs['headers'], {'x-goog-api-key': KEY})
        self.assertNotIn(KEY, json.dumps(response.data))
        self.assertNotIn(KEY, json.dumps(self.data(self.client.get(BASE + 'config/'))))

    def test_single_model_is_selected_and_locked(self):
        data = self.data(self.save('gemini-only')[0])
        self.assertEqual((data['assignments']['chat']['model'], data['single_model']), ('gemini-only', True))
        response = self.client.put(BASE + 'config/assignment/', {'model': 'gemini-only', 'feature': 'chat'}, format='json')
        self.assertEqual((response.status_code, response.data['data']['code']), (409, 'single_model'))

    def test_key_errors_map_to_clear_codes_and_store_nothing(self):
        cases = ((failing(401), 400, 'invalid_key'), (failing(429), 429, 'rate_limited'),
                 (failing(503), 502, 'unreachable'), (listing(), 400, 'no_models'))
        for response_, http_status, code in cases:
            with self.subTest(code=code), patch('requests.get', return_value=response_):
                response = self.client.post(BASE + 'config/key/', {'provider': 'gemini', 'api_key': KEY}, format='json')
            self.assertEqual((response.status_code, response.data['data']['code']), (http_status, code))
            self.assertNotIn(KEY, json.dumps(response.data))
            self.assertIsNone(LLMConfig.load())

    def test_network_failure(self):
        with patch('requests.get', side_effect=requests.ConnectionError(KEY)):
            response = self.client.post(BASE + 'config/key/', {'provider': 'gemini', 'api_key': KEY}, format='json')
        self.assertEqual((response.status_code, response.data['data']['code']), (502, 'unreachable'))
        self.assertNotIn(KEY, json.dumps(response.data))

    def test_input_validation(self):
        bad = ({'provider': 'gemini', 'api_key': 'too short'}, {'provider': 'gemini', 'api_key': 'x' * 401},
               {'provider': 'http://evil.example', 'api_key': KEY}, {'provider': 'gemini'}, {'api_key': KEY}, {})
        for payload in bad:
            with self.subTest(payload=list(payload)), patch('requests.get', side_effect=AssertionError('network')):
                response = self.client.post(BASE + 'config/key/', payload, format='json')
            self.assertEqual(response.status_code, 400)
            self.assertNotIn(KEY, json.dumps(response.data, default=str))
        self.assertIsNone(LLMConfig.load())

    def test_unavailable_encryption_is_explained_and_nothing_is_sent(self):
        with override_settings(LLM_CONFIG_ENCRYPTION_KEY=''), patch('requests.get', side_effect=AssertionError('network')):
            response = self.client.post(BASE + 'config/key/', {'provider': 'gemini', 'api_key': KEY}, format='json')
            state = self.data(self.client.get(BASE + 'config/'))
        self.assertEqual((response.status_code, response.data['data']['code']), (503, 'encryption_unavailable'))
        self.assertIn('LLM_CONFIG_ENCRYPTION_KEY', response.data['message'])
        self.assertFalse(state['encryption_available'])

    def test_the_key_is_masked_in_error_reports(self):
        response, _ = self.save(*TWO)
        self.assertEqual(tuple(response.wsgi_request.sensitive_post_parameters), ('api_key',))

    def test_delete_key(self):
        self.save(*TWO)
        data = self.data(self.client.delete(BASE + 'config/key/'))
        self.assertFalse(data['configured'])
        self.assertIsNone(LLMConfig.load())
        self.assertEqual(self.client.delete(BASE + 'config/key/').status_code, 200)  # idempotent

    # ── Modèle ──
    def test_model_choice(self):
        self.save(*TWO)
        for bad_body in ({'model': 'gemini-zzz'}, {'model': ''}, {}):
            body = {**bad_body, 'feature': 'chat'}
            self.assertEqual(self.client.put(BASE + 'config/assignment/', body, format='json').status_code, 400)
        self.assertEqual(LLMConfig.load().selected_model, '')
        data = self.data(self.client.put(BASE + 'config/assignment/', {'model': 'gemini-b', 'feature': 'chat'}, format='json'))
        self.assertEqual(data['assignments']['chat']['model'], 'gemini-b')
        data = self.data(self.client.put(BASE + 'config/assignment/', {'model': 'gemini-a', 'feature': 'chat'}, format='json'))
        self.assertEqual(data['assignments']['chat']['model'], 'gemini-a')

    def test_model_and_refresh_need_a_configuration(self):
        for method, path, body in (('put', 'config/assignment/', {'model': 'x', 'feature': 'chat'}), ('post', 'config/refresh/', {}),
                                   ('put', 'config/chat/', {'enabled': True, 'accept_privacy': True})):
            response = getattr(self.client, method)(BASE + path, body, format='json')
            self.assertEqual((response.status_code, response.data['data']['code']), (404, 'not_configured'))

    def test_refresh_reports_a_model_that_disappeared(self):
        self.save(*TWO)
        self.client.put(BASE + 'config/assignment/', {'model': 'gemini-a', 'feature': 'chat'}, format='json')
        with patch('requests.get', return_value=listing('gemini-b', 'gemini-c')):
            data = self.data(self.client.post(BASE + 'config/refresh/'))
        self.assertEqual((data['assignments']['chat'], data['lost_features']), (None, ['chat']))
        self.assertEqual([m['id'] for m in data['models']], ['gemini-b', 'gemini-c'])

    def test_refresh_errors(self):
        self.save(*TWO)
        with patch('requests.get', return_value=failing(401)):
            response = self.client.post(BASE + 'config/refresh/')
        self.assertEqual((response.status_code, response.data['data']['code']), (400, 'invalid_key'))
        self.assertEqual([m['id'] for m in LLMConfig.load().detected_models], list(TWO))  # liste inchangée

    # ── Interrupteur du chat ──
    def test_chat_switch_needs_the_acceptance(self):
        self.save(*TWO)
        response = self.client.put(BASE + 'config/chat/', {'enabled': True}, format='json')
        self.assertEqual((response.status_code, response.data['data']['code']), (400, 'privacy_not_accepted'))
        self.assertFalse(self.data(self.client.get(BASE + 'config/'))['chat_enabled'])
        data = self.data(self.client.put(BASE + 'config/chat/', {'enabled': True, 'accept_privacy': True}, format='json'))
        self.assertTrue(data['chat_enabled'])
        self.assertIsNotNone(data['privacy_accepted_at'])
        self.assertEqual(data['data_sent'], {'chat': 'question_text', 'ocr': 'document_images'})
        data = self.data(self.client.put(BASE + 'config/chat/', {'enabled': False}, format='json'))
        self.assertFalse(data['chat_enabled'])

    def test_chat_switch_validation(self):
        self.save(*TWO)
        for body in ({}, {'enabled': 'peut-être'}):
            self.assertEqual(self.client.put(BASE + 'config/chat/', body, format='json').status_code, 400)

    # ── Consommation ──
    def test_usage_periods(self):
        today = timezone.localdate()
        for days_ago, model in ((0, 'm-now'), (10, 'm-ten'), (40, 'm-old')):
            LLMUsage.objects.create(day=today - datetime.timedelta(days=days_ago), provider='gemini', model=model,
                                    feature='chat', requests=1, input_tokens=10, output_tokens=5)
        seven = self.data(self.client.get(BASE + 'usage/'))
        thirty = self.data(self.client.get(BASE + 'usage/?period=30d'))
        self.assertEqual((seven['period_days'], [m['model'] for m in seven['by_model']]), (7, ['m-now']))
        self.assertEqual((thirty['period_days'], sorted(m['model'] for m in thirty['by_model'])), (30, ['m-now', 'm-ten']))
        self.assertEqual(seven['measured_by'], 'predistock')
        for bad in ('1d', 'all', ''):
            response = self.client.get(BASE + f'usage/?period={bad}')
            self.assertEqual((response.status_code, response.data['data']['code']), (400, 'invalid_period'))

    # ── Sécurité ──
    def test_audit_log_has_who_what_never_the_key(self):
        with self.assertLogs('predistock.llm.audit', level='INFO') as logs:
            self.save(*TWO)
            with patch('requests.get', return_value=failing(401)):
                self.client.post(BASE + 'config/key/', {'provider': 'gemini', 'api_key': KEY}, format='json')
            self.client.put(BASE + 'config/assignment/', {'model': 'gemini-a', 'feature': 'chat'}, format='json')
            self.client.delete(BASE + 'config/key/')
        text = '\n'.join(logs.output)
        for expected in ('action=save_key provider=gemini', 'action=save_key_failed provider=gemini',
                         'code=invalid_key', 'action=assign_chat', 'action=delete_key', f'user={self.admin.pk}'):
            self.assertIn(expected, text)
        self.assertNotIn(KEY, text)
        self.assertNotIn(KEY[-4:], text)

    def test_the_key_is_not_in_the_database_in_clear(self):
        self.save(*TWO)
        self.assertNotIn(KEY, LLMConfig.load().encrypted_key)
        self.assertEqual(crypto.decrypt(LLMConfig.load().encrypted_key), KEY)

    def test_key_endpoints_are_throttled_but_reads_are_not(self):
        with patch.object(LLMConfigThrottle, 'THROTTLE_RATES', {'llm_config': '2/hour'}):
            statuses = []
            for _ in range(3):
                with patch('requests.get', return_value=failing(401)):
                    statuses.append(self.client.post(BASE + 'config/key/', {'provider': 'gemini', 'api_key': KEY},
                                                     format='json').status_code)
            self.assertEqual(statuses, [400, 400, 429])
            self.assertEqual(self.client.post(BASE + 'config/refresh/').status_code, 429)  # même plafond
            for _ in range(4):
                self.assertEqual(self.client.get(BASE + 'config/').status_code, 200)
                self.assertEqual(self.client.delete(BASE + 'config/key/').status_code, 200)

    def test_throttle_is_per_administrator(self):
        other = User.objects.create_user(username='api-admin2', email='a2@exemple.invalid', role='Administrateur')
        with patch.object(LLMConfigThrottle, 'THROTTLE_RATES', {'llm_config': '1/hour'}):
            with patch('requests.get', return_value=failing(401)):
                self.assertEqual(self.client.post(BASE + 'config/key/', {'provider': 'gemini', 'api_key': KEY}, format='json').status_code, 400)
                self.assertEqual(self.client.post(BASE + 'config/key/', {'provider': 'gemini', 'api_key': KEY}, format='json').status_code, 429)
                self.client.force_authenticate(other)
                self.assertEqual(self.client.post(BASE + 'config/key/', {'provider': 'gemini', 'api_key': KEY}, format='json').status_code, 400)

    def test_csrf_is_enforced_for_cookie_authentication(self):
        token = Token.objects.create(user=self.admin)
        cookie_client = APIClient(enforce_csrf_checks=True)
        cookie_client.cookies['auth_token'] = token.key
        for method, path, body in (('post', 'config/key/', {'provider': 'gemini', 'api_key': KEY}),
                                   ('put', 'config/assignment/', {'model': 'x', 'feature': 'chat'}), ('delete', 'config/key/', None)):
            with self.subTest(path=path), patch('requests.get', side_effect=AssertionError('network')):
                self.assertEqual(getattr(cookie_client, method)(BASE + path, body, format='json').status_code, 403)
        self.assertIsNone(LLMConfig.load())
        bearer = APIClient(enforce_csrf_checks=True)  # jeton en en-tête : pas de cookie à protéger
        bearer.credentials(HTTP_AUTHORIZATION=f'Bearer {token.key}')
        self.assertEqual(bearer.get(BASE + 'config/').status_code, 200)
