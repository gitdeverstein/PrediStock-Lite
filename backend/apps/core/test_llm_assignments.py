"""Lot (b) de l'affectation OCR / chat : un modèle par usage, redirection vers le chat, modèle unique, modèle disparu,
résolution par usage dans `call_llm`, routes de l'API et migration des données. Aucun appel réseau."""
import json
import os
from unittest.mock import MagicMock, patch

from cryptography.fernet import Fernet
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.core.llm import service
from apps.core.llm.models import LLMConfig, LLMUsage
from apps.core.llm.service import LLMCallError, LLMConfigError
from apps.core.test_llm_call import KEY, anthropic_ok, completions_ok, configure, http_error
from apps.stock.ocr import providers as ocr

VIS = {'id': 'claude-vis', 'capabilities': {'image_input': {'supported': True}}}
VIS2 = {'id': 'claude-vis-2', 'capabilities': {'image_input': {'supported': True}}}
TEXT = {'id': 'claude-text', 'capabilities': {'image_input': {'supported': False}}}
WEIRD = {'id': 'weird-a'}
BASE = '/api/core/llm/'


def listing(*items):
    response = MagicMock(status_code=200, content=b'{}')
    response.json.return_value = {'data': list(items), 'has_more': False}
    return response


@override_settings(LLM_CONFIG_ENCRYPTION_KEY=Fernet.generate_key().decode())
class AssignmentTests(TestCase):
    def setUp(self):
        cache.clear()
        self.admin = get_user_model().objects.create_user(username='as-admin', email='as@x.io')

    def assign(self, model, feature, **kwargs):
        return service.assign_model(model, feature, self.admin, **kwargs)

    def models(self):
        return LLMConfig.load().assignments

    def test_chat_accepts_any_listed_model(self):
        configure(models=[VIS, TEXT, WEIRD])
        for model in ('claude-vis', 'claude-text', 'weird-a'):
            result = self.assign(model, 'chat')
            self.assertEqual((result['assigned'], result['redirected'], result['reason']),
                             ([{'feature': 'chat', 'model': model}], False, None))
        self.assertEqual(self.models()['chat']['model'], 'weird-a')
        self.assertEqual(self.models()['chat']['by'], self.admin.pk)
        self.assertNotIn('ocr', self.models())

    def test_ocr_accepts_a_vision_model_without_touching_the_chat(self):
        configure(models=[VIS, TEXT])
        self.assign('claude-text', 'chat')
        result = self.assign('claude-vis', 'ocr')
        self.assertEqual((result['assigned'], result['redirected'], result['suggestions']),
                         ([{'feature': 'ocr', 'model': 'claude-vis'}], False, []))
        self.assertEqual((self.models()['ocr']['model'], self.models()['chat']['model']), ('claude-vis', 'claude-text'))

    def test_a_text_only_model_is_redirected_to_the_chat_with_suggestions(self):
        configure(models=[VIS, VIS2, TEXT])
        self.assign('claude-vis', 'chat')
        result = self.assign('claude-text', 'ocr')
        self.assertEqual((result['assigned'], result['redirected'], result['reason']),
                         ([{'feature': 'chat', 'model': 'claude-text'}], True, 'no_vision'))
        self.assertEqual(result['suggestions'], ['claude-vis', 'claude-vis-2'])
        self.assertEqual(result['replaced'], 'claude-vis')           # le chat a changé de modèle : dit explicitement
        self.assertNotIn('ocr', self.models())
        self.assertEqual(self.models()['chat']['model'], 'claude-text')

    def test_redirection_without_any_compatible_model_has_no_suggestions(self):
        configure(models=[TEXT, {'id': 'claude-text-2', 'capabilities': {'image_input': {'supported': False}}}])
        result = self.assign('claude-text', 'ocr')
        self.assertEqual((result['redirected'], result['suggestions']), (True, []))

    def test_unconfirmed_vision_is_refused_until_tested(self):
        configure(models=[VIS, WEIRD])
        with self.assertRaises(LLMConfigError) as ctx:
            self.assign('weird-a', 'ocr')
        self.assertEqual(ctx.exception.code, 'vision_untested')
        self.assertEqual(self.models(), {})

    def test_unconfirmed_vision_can_be_redirected_to_the_chat_when_the_admin_gives_up(self):
        configure(models=[VIS, WEIRD])
        result = self.assign('weird-a', 'ocr', redirect_unconfirmed=True)
        self.assertEqual((result['assigned'], result['redirected'], result['reason']),
                         ([{'feature': 'chat', 'model': 'weird-a'}], True, 'unconfirmed'))
        self.assertEqual(result['suggestions'], ['claude-vis'])
        self.assertNotIn('ocr', self.models())

    def test_after_a_successful_probe_the_ocr_is_accepted_and_after_a_failed_one_redirected(self):
        configure(models=[VIS, WEIRD, {'id': 'weird-b'}])
        with patch('apps.core.llm.probe.make_probe_image', return_value=(b'PNG', '482915')), \
                patch('requests.post', return_value=anthropic_ok('REF 482915')):
            service.probe_vision('weird-a', self.admin)
        self.assertEqual(self.assign('weird-a', 'ocr')['redirected'], False)
        with patch('apps.core.llm.probe.make_probe_image', return_value=(b'PNG', '482915')), \
                patch('requests.post', return_value=anthropic_ok('aucune image')):
            service.probe_vision('weird-b', self.admin)
        result = self.assign('weird-b', 'ocr')
        self.assertEqual((result['redirected'], result['reason']), (True, 'no_vision'))

    def test_unknown_model_and_unknown_feature_are_refused(self):
        configure(models=[VIS, TEXT])
        for model, feature, code in (('nope', 'chat', 'unknown_model'), ('claude-vis', 'forecast', 'unknown_feature')):
            with self.subTest(code=code), self.assertRaises(LLMConfigError) as ctx:
                self.assign(model, feature)
            self.assertEqual(ctx.exception.code, code)
        self.assertEqual(self.models(), {})

    def test_one_model_serves_both_usages_and_each_changes_independently(self):
        configure(models=[VIS, VIS2, TEXT])
        self.assign('claude-vis', 'chat')
        self.assign('claude-vis', 'ocr')
        self.assertEqual({k: v['model'] for k, v in self.models().items()}, {'chat': 'claude-vis', 'ocr': 'claude-vis'})
        self.assign('claude-text', 'chat')
        self.assertEqual({k: v['model'] for k, v in self.models().items()}, {'chat': 'claude-text', 'ocr': 'claude-vis'})
        self.assign('claude-vis-2', 'ocr')
        self.assertEqual({k: v['model'] for k, v in self.models().items()}, {'chat': 'claude-text', 'ocr': 'claude-vis-2'})

    def test_unassign_removes_only_that_usage(self):
        configure(models=[VIS, TEXT])
        self.assign('claude-vis', 'chat')
        self.assign('claude-vis', 'ocr')
        service.unassign_model('ocr', self.admin)
        self.assertEqual(list(self.models()), ['chat'])
        with self.assertRaises(LLMConfigError):
            service.unassign_model('forecast', self.admin)

    # ── modèle unique ──
    def test_a_single_vision_model_is_assigned_to_both_usages_and_locked(self):
        configure(models=[VIS])
        self.assertEqual({k: v['model'] for k, v in self.models().items()}, {'chat': 'claude-vis', 'ocr': 'claude-vis'})
        self.assertTrue(service.public_state()['single_model'])
        for call in (lambda: self.assign('claude-vis', 'ocr'), lambda: service.unassign_model('chat', self.admin)):
            with self.assertRaises(LLMConfigError) as ctx:
                call()
            self.assertEqual(ctx.exception.code, 'single_model')

    def test_a_single_text_only_model_serves_only_the_chat(self):
        configure(models=[TEXT])
        self.assertEqual({k: v['model'] for k, v in self.models().items()}, {'chat': 'claude-text'})

    def test_a_single_unknown_model_serves_only_the_chat(self):
        configure(models=[WEIRD])
        self.assertEqual(list(self.models()), ['chat'])

    def probe(self, model_id, answer):
        with patch('apps.core.llm.probe.make_probe_image', return_value=(b'PNG', '482915')), \
                patch('requests.post', return_value=anthropic_ok(answer)):
            return service.probe_vision(model_id, self.admin)

    def test_a_single_unknown_model_gets_the_ocr_once_the_test_succeeds(self):
        configure(models=[WEIRD])
        self.probe('weird-a', '482915')
        self.assertEqual({k: v['model'] for k, v in self.models().items()}, {'chat': 'weird-a', 'ocr': 'weird-a'})

    def test_a_single_unknown_model_that_fails_the_test_stays_on_the_chat(self):
        configure(models=[WEIRD])
        self.probe('weird-a', 'aucune idée')
        self.assertEqual(list(self.models()), ['chat'])

    def test_a_failed_test_removes_the_ocr_from_the_tested_model(self):
        configure(models=[{'id': 'claude-old'}, TEXT])  # lit les images d'après la table, que le test dément
        self.assign('claude-old', 'ocr')
        self.probe('claude-old', 'aucune idée')
        self.assertNotIn('ocr', self.models())
        self.assertEqual(LLMConfig.load().lost_features, ['ocr'])

    # ── actualisation ──
    def refresh(self, *items):
        with patch('requests.get', return_value=listing(*items)):
            return service.refresh_models(self.admin)

    def test_a_model_that_disappears_loses_its_usage_and_is_reported(self):
        configure(models=[VIS, VIS2, TEXT])
        self.assign('claude-text', 'chat')
        self.assign('claude-vis', 'ocr')
        self.refresh(VIS2, TEXT)
        config = LLMConfig.load()
        self.assertEqual((list(config.assignments), config.lost_features), (['chat'], ['ocr']))
        state = service.public_state()
        self.assertEqual((state['assignments']['ocr'], state['lost_features']), (None, ['ocr']))
        self.assertEqual(state['assignments']['chat']['model'], 'claude-text')
        self.assign('claude-vis-2', 'ocr')
        self.assertEqual(LLMConfig.load().lost_features, [])

    def test_an_ocr_model_that_stops_reading_images_is_dropped(self):
        configure(models=[VIS, TEXT])
        self.assign('claude-vis', 'ocr')
        self.refresh({'id': 'claude-vis', 'capabilities': {'image_input': {'supported': False}}}, TEXT)
        self.assertEqual((LLMConfig.load().assignments, LLMConfig.load().lost_features), ({}, ['ocr']))

    def test_when_only_one_model_remains_it_is_assigned_to_what_it_supports(self):
        configure(models=[VIS, TEXT])
        self.assign('claude-text', 'chat')
        self.refresh(VIS)
        self.assertEqual({k: v['model'] for k, v in self.models().items()}, {'chat': 'claude-vis', 'ocr': 'claude-vis'})
        self.assertEqual(LLMConfig.load().lost_features, [])

    def test_changing_provider_clears_assignments(self):
        configure(models=[VIS, TEXT])
        self.assign('claude-vis', 'chat')
        configure('openai', models=[{'id': 'gpt-4o'}, {'id': 'gpt-4o-mini'}])
        self.assertEqual((LLMConfig.load().assignments, LLMConfig.load().lost_features), ({}, []))

    def test_replacing_the_key_of_the_same_provider_keeps_assignments(self):
        configure(models=[VIS, TEXT])
        self.assign('claude-vis', 'ocr')
        configure(models=[VIS, TEXT])
        self.assertEqual(list(self.models()), ['ocr'])

    # ── appels : un modèle par usage, consommation par usage ──
    def test_each_usage_calls_its_own_model_and_is_counted_separately(self):
        configure(models=[VIS, TEXT])
        self.assign('claude-text', 'chat')
        self.assign('claude-vis', 'ocr')
        with patch('requests.post', return_value=anthropic_ok()) as post:
            chat = service.call_llm('chat', 'hi')
            ocr = service.call_llm('ocr', 'x', image=(b'I', 'image/png'), require_vision=True, site_only=True)
        self.assertEqual((chat.model, ocr.model), ('claude-text', 'claude-vis'))
        self.assertEqual([call.kwargs['json']['model'] for call in post.call_args_list], ['claude-text', 'claude-vis'])
        rows = {(row.feature, row.model): row.requests for row in LLMUsage.objects.all()}
        self.assertEqual(rows, {('chat', 'claude-text'): 1, ('ocr', 'claude-vis'): 1})

    def test_a_usage_without_an_assignment_does_not_borrow_another_usage_model(self):
        configure(models=[VIS, TEXT])
        self.assign('claude-vis', 'chat')
        with patch('requests.post', side_effect=AssertionError('network')):
            with self.assertRaises(LLMCallError) as ctx:
                service.call_llm('ocr', 'x', image=(b'I', 'image/png'), require_vision=True, site_only=True)
        self.assertEqual(ctx.exception.code, 'not_configured')

    def test_environment_fallback_is_unchanged_when_nothing_is_assigned(self):
        configure(models=[VIS, TEXT])
        with patch('requests.post', return_value=anthropic_ok()):
            result = service.call_llm('ocr', 'x', fallback=('anthropic', 'ENV-KEY-0123456789abcdef', 'claude-env'))
        self.assertEqual((result.source, result.model), ('env', 'claude-env'))

    def test_public_state_exposes_assignments_without_the_author_or_the_key(self):
        configure(models=[VIS, TEXT])
        self.assign('claude-vis', 'ocr')
        state = service.public_state()
        self.assertEqual(set(state['assignments']), {'ocr', 'chat'})
        self.assertEqual(set(state['assignments']['ocr']), {'model', 'at'})
        self.assertNotIn(KEY, str(state))

    def test_ocr_forced_by_environment_is_reported(self):
        configure(models=[VIS, TEXT])
        with patch.dict('os.environ', {'OCR_PROVIDER': 'gemini'}):
            self.assertTrue(service.public_state()['ocr_forced_by_env'])
        with patch.dict('os.environ', {'OCR_PROVIDER': 'auto'}):
            self.assertFalse(service.public_state()['ocr_forced_by_env'])


@override_settings(LLM_CONFIG_ENCRYPTION_KEY=Fernet.generate_key().decode())
class AssignmentApiTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create_user(username='asapi-admin', email='asapi-admin@exemple.invalid', role='Administrateur')
        cls.simple = User.objects.create_user(username='asapi-simple', email='asapi-simple@exemple.invalid')

    def setUp(self):
        cache.clear()
        configure(models=[VIS, TEXT, WEIRD])
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def put(self, **body):
        return self.client.put(BASE + 'config/assignment/', body, format='json')

    def test_assignment_returns_state_and_an_explicit_result(self):
        response = self.put(model='claude-vis', feature='ocr')
        data = response.data['data']
        self.assertEqual(response.status_code, 200)
        self.assertEqual(data['result'], {'assigned': [{'feature': 'ocr', 'model': 'claude-vis'}], 'redirected': False,
                                          'reason': None, 'suggestions': [], 'replaced': ''})
        self.assertEqual(data['assignments']['ocr']['model'], 'claude-vis')

    def test_redirection_is_never_silent(self):
        response = self.put(model='claude-text', feature='ocr')
        result = response.data['data']['result']
        self.assertEqual((response.status_code, result['redirected'], result['reason'], result['suggestions']),
                         (200, True, 'no_vision', ['claude-vis']))
        self.assertEqual(response.data['data']['assignments']['chat']['model'], 'claude-text')
        self.assertIsNone(response.data['data']['assignments']['ocr'])

    def test_unconfirmed_vision_needs_a_test_or_an_explicit_redirect(self):
        response = self.put(model='weird-a', feature='ocr')
        self.assertEqual((response.status_code, response.data['data']['code']), (409, 'vision_untested'))
        response = self.put(model='weird-a', feature='ocr', redirect_unconfirmed=True)
        self.assertEqual((response.status_code, response.data['data']['result']['reason']), (200, 'unconfirmed'))

    def test_invalid_requests(self):
        self.assertEqual(self.put(model='claude-vis', feature='forecast').status_code, 400)
        self.assertEqual(self.put(feature='chat').status_code, 400)
        response = self.put(model='nope', feature='chat')
        self.assertEqual((response.status_code, response.data['data']['code']), (400, 'unknown_model'))

    def test_delete_assignment(self):
        self.put(model='claude-vis', feature='ocr')
        response = self.client.delete(BASE + 'config/assignment/ocr/')
        self.assertEqual((response.status_code, response.data['data']['assignments']['ocr']), (200, None))
        response = self.client.delete(BASE + 'config/assignment/forecast/')
        self.assertEqual((response.status_code, response.data['data']['code']), (400, 'unknown_feature'))

    def test_probe_route_returns_the_result_and_the_updated_state(self):
        with patch('apps.core.llm.probe.make_probe_image', return_value=(b'PNG', '482915')), \
                patch('requests.post', return_value=anthropic_ok('482915')):
            response = self.client.post(BASE + 'config/probe-vision/', {'model': 'weird-a'}, format='json')
        data = response.data['data']
        self.assertEqual((response.status_code, data['probe']['state'], data['probe']['detail']), (200, 'yes', 'read'))
        by_id = {m['id']: m for m in data['models']}
        self.assertEqual(by_id['weird-a']['vision'], {'state': 'yes', 'source': 'probe'})
        self.assertNotIn(KEY, str(response.data))

    def test_probe_route_errors(self):
        self.assertEqual(self.client.post(BASE + 'config/probe-vision/', {'model': 'nope'}, format='json').data['data']['code'],
                         'unknown_model')
        with patch('requests.post', return_value=http_error(503)):
            response = self.client.post(BASE + 'config/probe-vision/', {'model': 'weird-a'}, format='json')
        self.assertEqual((response.status_code, response.data['data']['code']), (502, 'unreachable'))
        self.assertEqual(LLMConfig.load().vision_probes, {})

    def test_probe_route_is_throttled(self):
        from apps.core.throttling import LLMProbeThrottle
        with patch.object(LLMProbeThrottle, 'THROTTLE_RATES', {'llm_probe': '2/hour'}), \
                patch('requests.post', return_value=http_error(503)):
            codes = [self.client.post(BASE + 'config/probe-vision/', {'model': 'weird-a'}, format='json').status_code
                     for _ in range(3)]
        self.assertEqual(codes, [502, 502, 429])

    def test_rights(self):
        anonymous, simple = APIClient(), APIClient()
        simple.force_authenticate(self.simple)
        for client, expected in ((anonymous, 401), (simple, 403)):
            for method, path in (('put', 'config/assignment/'), ('delete', 'config/assignment/ocr/'),
                                 ('post', 'config/probe-vision/')):
                with self.subTest(expected=expected, path=path), patch('requests.post', side_effect=AssertionError('network')):
                    self.assertEqual(getattr(client, method)(BASE + path, {'model': 'claude-vis', 'feature': 'ocr'},
                                                              format='json').status_code, expected)

    def test_status_is_true_once_any_usage_has_a_model(self):
        simple = APIClient()
        simple.force_authenticate(self.simple)
        self.assertEqual(simple.get(BASE + 'status/').data['data'], {'configured': False})
        self.put(model='claude-vis', feature='ocr')
        self.assertEqual(simple.get(BASE + 'status/').data['data'], {'configured': True})


GPT4O = {'id': 'gpt-4o'}
GPT41 = {'id': 'gpt-4.1'}
GPT35 = {'id': 'gpt-3.5-turbo'}
CHAT_ANSWER = json.dumps({'intent': 'COUNT', 'entities': {}})


@override_settings(LLM_CONFIG_ENCRYPTION_KEY=Fernet.generate_key().decode(), CHAT_LLM_ENABLED=True,
                   CHAT_LLM_DAILY_LIMIT=20, CHAT_LLM_TIMEOUT=6.0)
class EndToEndWiringTests(TestCase):
    """Le chat (`/api/forecasting/chat/`) et l'OCR (`_ocr_page_vision`) lisent chacun leur propre affectation."""

    def setUp(self):
        cache.clear()
        self.admin = get_user_model().objects.create_user(username='e2e-admin', email='e2e@x.io')
        patcher = patch.dict(os.environ, {'CHAT_LLM_API_KEY': '', 'OCR_GEMINI_API_KEY': '', 'MISTRAL_API_KEY': '',
                                          'ANTHROPIC_API_KEY': '', 'OCR_PROVIDER': 'auto'})
        patcher.start()
        self.addCleanup(patcher.stop)
        configure('openai', models=[GPT4O, GPT41, GPT35])

    def ask(self):
        client = APIClient()
        client.force_authenticate(self.admin)
        return client.post('/api/forecasting/chat/', {'message': 'blabla xyz'}, format='json')

    def assign(self, model, feature):
        return service.assign_model(model, feature, self.admin)

    def refresh(self, *items):
        with patch('requests.get', return_value=listing(*items)):
            service.refresh_models(self.admin)

    def test_chat_and_ocr_reach_the_provider_with_their_own_model(self):
        self.assign('gpt-4.1', 'chat')
        self.assign('gpt-4o', 'ocr')
        with patch('requests.post', return_value=completions_ok(CHAT_ANSWER)) as post:
            self.assertEqual(self.ask().status_code, 200)
        self.assertEqual(post.call_args.kwargs['json']['model'], 'gpt-4.1')
        with patch('requests.post', return_value=completions_ok('[]')) as post:
            self.assertEqual(ocr._ocr_page_vision(b'IMG', 'image/png'), [])
        self.assertEqual(post.call_args.kwargs['json']['model'], 'gpt-4o')
        rows = {(row.feature, row.model): row.requests for row in LLMUsage.objects.all()}
        self.assertEqual(rows, {('chat', 'gpt-4.1'): 1, ('ocr', 'gpt-4o'): 1})

    def test_an_ocr_only_assignment_leaves_the_chat_local(self):
        self.assign('gpt-4o', 'ocr')
        with patch('requests.post', side_effect=AssertionError('network')):
            self.assertEqual(self.ask().status_code, 200)
        self.assertEqual(LLMUsage.objects.count(), 0)

    def test_a_chat_only_assignment_never_serves_the_ocr(self):
        self.assign('gpt-4o', 'chat')       # un modèle qui lit les images, mais affecté au chat seulement
        with patch.dict(os.environ, {'MISTRAL_API_KEY': 'legacy'}), \
                patch.object(ocr, '_ocr_with_mistral', return_value=['legacy-row']) as legacy, \
                patch('requests.post', side_effect=AssertionError('site')):
            self.assertEqual(ocr._ocr_page_vision(b'IMG'), ['legacy-row'])
        legacy.assert_called_once()

    def test_a_text_only_chat_model_never_receives_a_document(self):
        self.assign('gpt-3.5-turbo', 'chat')
        with patch.dict(os.environ, {'MISTRAL_API_KEY': 'legacy'}), \
                patch.object(ocr, '_ocr_with_mistral', return_value=['legacy-row']), \
                patch('requests.post', side_effect=AssertionError('site')):
            self.assertEqual(ocr._ocr_page_vision(b'IMG'), ['legacy-row'])

    def test_a_forced_ocr_provider_ignores_the_ocr_assignment(self):
        self.assign('gpt-4o', 'ocr')
        with patch.dict(os.environ, {'OCR_PROVIDER': 'mistral'}), \
                patch.object(ocr, '_ocr_with_mistral', return_value=['forced-row']) as forced, \
                patch('requests.post', side_effect=AssertionError('site')):
            self.assertEqual(ocr._ocr_page_vision(b'IMG'), ['forced-row'])
        forced.assert_called_once()

    def test_when_the_chat_model_disappears_the_chat_stays_local_without_error(self):
        self.assign('gpt-4.1', 'chat')
        self.refresh(GPT4O, GPT35)
        self.assertEqual(LLMConfig.load().lost_features, ['chat'])
        with patch('requests.post', side_effect=AssertionError('network')):
            self.assertEqual(self.ask().status_code, 200)

    def test_when_the_ocr_model_disappears_the_ocr_falls_back_to_the_environment_path(self):
        self.assign('gpt-4o', 'ocr')
        self.refresh(GPT41, GPT35)
        self.assertEqual(LLMConfig.load().lost_features, ['ocr'])
        with patch.dict(os.environ, {'MISTRAL_API_KEY': 'legacy'}), \
                patch.object(ocr, '_ocr_with_mistral', return_value=['legacy-row']), \
                patch('requests.post', side_effect=AssertionError('site')):
            self.assertEqual(ocr._ocr_page_vision(b'IMG'), ['legacy-row'])

    def test_deleting_the_key_returns_both_usages_to_the_environment(self):
        self.assign('gpt-4.1', 'chat')
        self.assign('gpt-4o', 'ocr')
        service.delete_key(self.admin)
        with patch('requests.post', side_effect=AssertionError('network')):
            self.assertEqual(self.ask().status_code, 200)
        with patch.dict(os.environ, {'MISTRAL_API_KEY': 'legacy'}), \
                patch.object(ocr, '_ocr_with_mistral', return_value=['legacy-row']):
            self.assertEqual(ocr._ocr_page_vision(b'IMG'), ['legacy-row'])


class AssignmentMigrationTests(TransactionTestCase):
    """La migration 0011 remplace `selected_model` / `selection_lost` par `assignments` / `lost_features`."""
    before = [('core', '0010_llm_vision_probes')]
    after = [('core', '0011_llm_assignments')]

    def tearDown(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())

    def migrate_from(self, *, selected_model, vision, lost=False):
        executor = MigrationExecutor(connection)
        executor.migrate(self.before)
        old = executor.loader.project_state(self.before).apps.get_model('core', 'LLMConfig')
        old.objects.create(pk=1, provider='anthropic', encrypted_key='x', key_last4='1234', selected_model=selected_model,
                           detected_models=[{'id': 'm1', 'vision': vision}, {'id': 'm2', 'vision': False}],
                           selection_lost=lost)
        executor = MigrationExecutor(connection)
        executor.migrate(self.after)
        new = executor.loader.project_state(self.after).apps.get_model('core', 'LLMConfig')
        return new.objects.get(pk=1)

    def test_a_chosen_vision_model_serves_both_usages(self):
        config = self.migrate_from(selected_model='m1', vision=True)
        self.assertEqual({k: v['model'] for k, v in config.assignments.items()}, {'chat': 'm1', 'ocr': 'm1'})
        self.assertEqual(config.lost_features, [])

    def test_a_chosen_model_without_vision_serves_only_the_chat(self):
        config = self.migrate_from(selected_model='m1', vision=None)
        self.assertEqual({k: v['model'] for k, v in config.assignments.items()}, {'chat': 'm1'})

    def test_no_choice_and_a_lost_choice(self):
        config = self.migrate_from(selected_model='', vision=True, lost=True)
        self.assertEqual((config.assignments, config.lost_features), ({}, ['chat']))
