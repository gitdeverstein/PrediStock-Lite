"""Lot (a) de la configuration IA : chiffrement, détection des modèles par fournisseur, choix du modèle.

Aucun appel réseau : `requests.get` est simulé.
"""
import json
from unittest import mock

import requests
from cryptography.fernet import Fernet
from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase, override_settings

from apps.core.llm import crypto, providers, service
from apps.core.llm.models import LLMConfig
from apps.core.llm.providers import ProviderError
from apps.core.llm.service import LLMConfigError

KEY = 'AIzaSyFAKE_KEY_FOR_TESTS_0123456789abcd'
SECRET_TAIL = KEY[-4:]


class FakeResponse:
    def __init__(self, status=200, payload=None, body=None):
        self.status_code = status
        self.content = body if body is not None else json.dumps(payload if payload is not None else {}).encode()
        self._payload = payload

    def json(self):
        if self._payload is None:
            raise ValueError('not json')
        return self._payload


def gemini_page(*names, token=None):
    page = {'models': [{'name': f'models/{n}', 'displayName': n, 'supportedGenerationMethods': ['generateContent']}
                       for n in names]}
    if token:
        page['nextPageToken'] = token
    return page


def patch_get(*responses):
    return mock.patch.object(providers.requests, 'get', side_effect=list(responses))


class ProviderListingTests(TestCase):
    def test_gemini_keeps_text_generation_models_only(self):
        payload = {'models': [
            {'name': 'models/gemini-3.5-flash', 'displayName': 'Flash', 'supportedGenerationMethods': ['generateContent']},
            {'name': 'models/text-embedding-004', 'supportedGenerationMethods': ['embedContent']},
            {'name': 'models/gemini-3-pro-image', 'supportedGenerationMethods': ['generateContent']},
            {'name': 'models/gemini-x-tts', 'supportedGenerationMethods': ['generateContent']},
            {'name': 'models/gemma-3', 'supportedGenerationMethods': ['generateContent']},
        ]}
        with patch_get(FakeResponse(payload=payload)) as get:
            models = providers.list_models('gemini', KEY)
        self.assertEqual([m['id'] for m in models], ['gemini-3.5-flash', 'gemma-3'])
        self.assertIs(models[0]['vision'], True)   # famille Gemini : inféré
        self.assertIsNone(models[1]['vision'])     # inconnu : jamais utilisé pour l'OCR
        _, kwargs = get.call_args
        self.assertEqual(kwargs['headers'], {'x-goog-api-key': KEY})
        self.assertNotIn(KEY, get.call_args.args[0])  # la clé n'est pas dans l'URL
        self.assertIs(kwargs['allow_redirects'], False)
        self.assertEqual(kwargs['timeout'], providers.TIMEOUT)

    def test_gemini_follows_pagination(self):
        with patch_get(FakeResponse(payload=gemini_page('gemini-a', token='next')),
                       FakeResponse(payload=gemini_page('gemini-b'))) as get:
            models = providers.list_models('gemini', KEY)
        self.assertEqual([m['id'] for m in models], ['gemini-a', 'gemini-b'])
        self.assertEqual(get.call_args.kwargs['params']['pageToken'], 'next')

    def test_anthropic_declared_capability_wins(self):
        payload = {'data': [
            {'id': 'claude-a', 'display_name': 'A', 'capabilities': {'image_input': {'supported': False}}},
            {'id': 'claude-b', 'display_name': 'B', 'capabilities': {'image_input': {'supported': True}}},
            {'id': 'claude-c', 'display_name': 'C'},
        ], 'has_more': False}
        with patch_get(FakeResponse(payload=payload)) as get:
            models = providers.list_models('anthropic', 'sk-ant-FAKEKEY0123456789')
        self.assertEqual([(m['id'], m['vision']) for m in models],
                         [('claude-a', False), ('claude-b', True), ('claude-c', True)])
        self.assertEqual(get.call_args.kwargs['headers']['anthropic-version'], '2023-06-01')

    def test_mistral_keeps_chat_models(self):
        payload = {'data': [
            {'id': 'mistral-large', 'capabilities': {'completion_chat': True, 'vision': True}},
            {'id': 'mistral-embed', 'capabilities': {'completion_chat': False}},
            {'id': 'codestral', 'capabilities': {'completion_chat': True, 'vision': False}},
            {'id': 'mistral-moderation', 'capabilities': {'completion_chat': True}},
        ]}
        with patch_get(FakeResponse(payload=payload)):
            models = providers.list_models('mistral', 'FAKEMISTRALKEY0123456789')
        self.assertEqual([(m['id'], m['vision']) for m in models], [('mistral-large', True), ('codestral', False)])

    def test_openai_filters_on_name(self):
        payload = {'data': [{'id': i} for i in ('gpt-4o', 'gpt-3.5-turbo', 'text-embedding-3-small', 'whisper-1',
                                                 'dall-e-3', 'gpt-4o-audio-preview', 'omni-moderation-latest', 'o3-mini')]}
        with patch_get(FakeResponse(payload=payload)):
            models = providers.list_models('openai', 'sk-FAKEOPENAIKEY0123456789')
        self.assertEqual([(m['id'], m['vision']) for m in models],
                         [('gpt-4o', True), ('gpt-3.5-turbo', False), ('o3-mini', False)])  # familles connues sans vision

    def test_duplicates_are_removed(self):
        with patch_get(FakeResponse(payload={'data': [{'id': 'gpt-4o'}, {'id': 'gpt-4o'}]})):
            self.assertEqual(len(providers.list_models('openai', 'sk-FAKEOPENAIKEY0123456789')), 1)

    def assert_code(self, response, code, provider='openai'):
        with patch_get(response):
            with self.assertRaises(ProviderError) as ctx:
                providers.list_models(provider, 'sk-FAKEOPENAIKEY0123456789')
        self.assertEqual(ctx.exception.code, code)
        self.assertNotIn('FAKEOPENAIKEY', str(ctx.exception))

    def test_error_mapping(self):
        self.assert_code(FakeResponse(401, {}), 'invalid_key')
        self.assert_code(FakeResponse(403, {}), 'invalid_key')
        self.assert_code(FakeResponse(400, {}), 'invalid_key', provider='gemini')  # Gemini : 400 = clé invalide
        self.assert_code(FakeResponse(400, {}), 'bad_response')
        self.assert_code(FakeResponse(429, {}), 'rate_limited')
        self.assert_code(FakeResponse(503, {}), 'unreachable')
        self.assert_code(FakeResponse(302, {}), 'bad_response')            # redirection jamais suivie
        self.assert_code(FakeResponse(200, None, body=b'<html>'), 'bad_response')
        self.assert_code(FakeResponse(200, {'data': 'oops'}), 'bad_response')
        self.assert_code(FakeResponse(200, {'unexpected': []}), 'bad_response')
        self.assert_code(FakeResponse(200, [1, 2]), 'bad_response')

    def test_network_failures_do_not_leak_details(self):
        for exc in (requests.Timeout('https://x?key=SECRETVALUE'), requests.ConnectionError('boom')):
            with mock.patch.object(providers.requests, 'get', side_effect=exc):
                with self.assertRaises(ProviderError) as ctx:
                    providers.list_models('openai', 'sk-FAKEOPENAIKEY0123456789')
            self.assertEqual(ctx.exception.code, 'unreachable')
            self.assertNotIn('SECRETVALUE', str(ctx.exception))
            self.assertIsNone(ctx.exception.__cause__)

    def test_unknown_provider_is_refused(self):
        with self.assertRaises(ProviderError) as ctx:
            providers.list_models('http://evil.example', KEY)
        self.assertEqual(ctx.exception.code, 'unsupported_provider')

    def test_key_format(self):
        for bad in ('', 'short', 'has space inside the key 0123456789', 'a' * 301, 'clé-avec-accent-0123456789', 'a\nb' * 10):
            with self.assertRaises(ProviderError):
                providers.normalize_key(bad)
        self.assertEqual(providers.normalize_key(f'  {KEY}\n'), KEY)

    def test_provider_suggestion_from_prefix(self):
        self.assertEqual(providers.suggest_provider('sk-ant-abc'), 'anthropic')
        self.assertEqual(providers.suggest_provider('sk-proj-abc'), 'openai')
        self.assertEqual(providers.suggest_provider('AIzaabc'), 'gemini')
        self.assertIsNone(providers.suggest_provider('abcdef0123456789'))


@override_settings(LLM_CONFIG_ENCRYPTION_KEY=Fernet.generate_key().decode())
class StorageTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = get_user_model().objects.create_user(username='adm', email='a@x.io', password='x' * 12)

    def save(self, *names, key=KEY, provider='gemini'):
        with patch_get(FakeResponse(payload=gemini_page(*names))):
            return service.save_key(provider, key, self.admin)

    def test_key_is_encrypted_and_never_stored_in_clear(self):
        self.save('gemini-a', 'gemini-b')
        with connection.cursor() as cursor:
            cursor.execute('SELECT * FROM core_llmconfig')
            row = ' '.join(str(value) for value in cursor.fetchone())
        self.assertNotIn(KEY, row)
        self.assertNotIn(KEY[:12], row)
        self.assertIsNone(LLMConfig.load().assigned_model('chat') or None)  # aucun modèle choisi
        service.assign_model('gemini-b', 'chat', self.admin)
        config = LLMConfig.load()
        self.assertEqual((config.provider, crypto.decrypt(config.encrypted_key), config.assigned_model('chat')), ('gemini', KEY, 'gemini-b'))

    def test_public_state_never_contains_the_key(self):
        self.save('gemini-a', 'gemini-b')
        state = service.public_state()
        dumped = json.dumps(state)
        self.assertNotIn(KEY, dumped)
        self.assertNotIn(KEY[:12], dumped)
        self.assertEqual(state['key_hint'], f'…{SECRET_TAIL}')
        self.assertEqual(state['provider'], 'gemini')
        self.assertFalse(state['single_model'])

    def test_unconfigured_state(self):
        self.assertEqual(service.public_state(),
                         {'configured': False, 'encryption_available': True, 'chat_forced_by_env': False})

    def test_single_model_is_selected_and_locked(self):
        config = self.save('gemini-only')
        self.assertEqual(config.assigned_model('chat') or '', 'gemini-only')
        self.assertTrue(service.public_state()['single_model'])
        with self.assertRaises(LLMConfigError) as ctx:
            service.assign_model('gemini-only', 'chat', self.admin)
        self.assertEqual(ctx.exception.code, 'single_model')

    def test_model_must_come_from_detected_list(self):
        self.save('gemini-a', 'gemini-b')
        with self.assertRaises(LLMConfigError) as ctx:
            service.assign_model('gemini-zzz', 'chat', self.admin)
        self.assertEqual(ctx.exception.code, 'unknown_model')
        self.assertEqual(LLMConfig.load().assigned_model('chat') or '', '')
        service.assign_model('gemini-a', 'chat', self.admin)
        service.assign_model('gemini-b', 'chat', self.admin)
        self.assertEqual(LLMConfig.load().assigned_model('chat') or '', 'gemini-b')

    def test_invalid_key_stores_nothing(self):
        with patch_get(FakeResponse(401, {})):
            with self.assertRaises(ProviderError):
                service.save_key('gemini', KEY, self.admin)
        self.assertIsNone(LLMConfig.load())

    def test_no_models_stores_nothing(self):
        with patch_get(FakeResponse(payload={'models': []})):
            with self.assertRaises(LLMConfigError) as ctx:
                service.save_key('gemini', KEY, self.admin)
        self.assertEqual(ctx.exception.code, 'no_models')
        self.assertIsNone(LLMConfig.load())

    def test_refresh_flags_a_model_that_disappeared(self):
        self.save('gemini-a', 'gemini-b')
        service.assign_model('gemini-a', 'chat', self.admin)
        with patch_get(FakeResponse(payload=gemini_page('gemini-b', 'gemini-c'))):
            service.refresh_models(self.admin)
        config = LLMConfig.load()
        self.assertEqual(config.assigned_model('chat') or '', '')
        self.assertEqual(config.lost_features, ['chat'])
        self.assertEqual(service.public_state()['lost_features'], ['chat'])
        self.assertFalse(service.has_credentials())

    def test_refresh_keeps_a_model_that_is_still_there(self):
        self.save('gemini-a', 'gemini-b')
        service.assign_model('gemini-b', 'chat', self.admin)
        with patch_get(FakeResponse(payload=gemini_page('gemini-a', 'gemini-b', 'gemini-c'))):
            service.refresh_models(self.admin)
        self.assertEqual(LLMConfig.load().assigned_model('chat') or '', 'gemini-b')
        self.assertEqual(LLMConfig.load().lost_features, [])

    def test_replacing_the_key_keeps_a_single_row(self):
        self.save('gemini-a', 'gemini-b')
        self.save('gemini-a', 'gemini-b', key='AIzaSyOTHER_KEY_FOR_TESTS_0123456789zz')
        self.assertEqual(LLMConfig.objects.count(), 1)
        self.assertEqual(LLMConfig.load().key_last4, '89zz')

    def test_changing_provider_resets_the_selection(self):
        self.save('gemini-a', 'gemini-b')
        service.assign_model('gemini-a', 'chat', self.admin)
        with patch_get(FakeResponse(payload={'data': [{'id': 'gpt-4o'}, {'id': 'gpt-4.1'}]})):
            service.save_key('openai', 'sk-FAKEOPENAIKEY0123456789', self.admin)
        self.assertEqual(LLMConfig.load().provider, 'openai')
        self.assertEqual(LLMConfig.load().assigned_model('chat') or '', '')

    def test_delete_key(self):
        self.save('gemini-a', 'gemini-b')
        service.delete_key(self.admin)
        self.assertIsNone(LLMConfig.load())
        service.delete_key(self.admin)  # idempotent

    def test_operations_need_a_configuration(self):
        for call in (lambda: service.refresh_models(self.admin), lambda: service.assign_model('x', 'chat', self.admin)):
            with self.assertRaises(LLMConfigError) as ctx:
                call()
            self.assertEqual(ctx.exception.code, 'not_configured')

    def test_unreadable_key_after_encryption_key_change(self):
        self.save('gemini-a', 'gemini-b')
        service.assign_model('gemini-a', 'chat', self.admin)
        with override_settings(LLM_CONFIG_ENCRYPTION_KEY=Fernet.generate_key().decode()):
            self.assertFalse(service.has_credentials())
            with self.assertRaises(LLMConfigError) as ctx:
                service.refresh_models(self.admin)
            self.assertEqual(ctx.exception.code, 'key_unreadable')

    def test_audit_log_never_contains_the_key(self):
        with self.assertLogs('predistock.llm.audit', level='INFO') as logs:
            self.save('gemini-a', 'gemini-b')
        text = '\n'.join(logs.output)
        self.assertIn('action=save_key provider=gemini', text)
        self.assertNotIn(KEY, text)
        self.assertNotIn(SECRET_TAIL, text)


class EncryptionRequiredTests(TestCase):
    def test_refused_without_encryption_key(self):
        for value in ('', 'not-a-fernet-key'):
            with override_settings(LLM_CONFIG_ENCRYPTION_KEY=value):
                self.assertFalse(crypto.encryption_available())
                self.assertFalse(service.public_state()['encryption_available'])
                with patch_get() as get:  # aucun appel au fournisseur : la clé ne part nulle part
                    with self.assertRaises(LLMConfigError) as ctx:
                        service.save_key('gemini', KEY, None)
                self.assertEqual(ctx.exception.code, 'encryption_unavailable')
                get.assert_not_called()
        self.assertIsNone(LLMConfig.load())

    @override_settings(LLM_CONFIG_ENCRYPTION_KEY=Fernet.generate_key().decode())
    def test_round_trip_and_tamper_detection(self):
        token = crypto.encrypt('secret-value-0123456789')
        self.assertNotIn('secret-value', token)
        self.assertEqual(crypto.decrypt(token), 'secret-value-0123456789')
        with self.assertRaises(crypto.DecryptionFailed):
            crypto.decrypt(token[:-4] + 'AAAA')
