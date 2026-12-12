"""Lot (a) de l'affectation OCR / chat : capacité « lecture d'images » (API, test réel, table) et test d'image.
Aucun appel réseau : `requests.get` / `requests.post` sont simulés."""
import io
from unittest.mock import patch

from cryptography.fernet import Fernet
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import SimpleTestCase, TestCase, override_settings
from PIL import Image

from apps.core.llm import capabilities, probe, service
from apps.core.llm.models import LLMConfig, LLMUsage
from apps.core.llm.providers import ProviderError
from apps.core.llm.service import LLMConfigError
from apps.core.test_llm_call import anthropic_ok, configure, http_error


class TableTests(SimpleTestCase):
    def check(self, provider, expected):
        for model_id, value in expected.items():
            with self.subTest(provider=provider, model=model_id):
                self.assertIs(capabilities.table_vision(provider, model_id), value)

    def test_openai_families(self):
        self.check('openai', {'gpt-4o': True, 'gpt-4o-mini': True, 'gpt-4.1': True, 'gpt-4-turbo': True, 'gpt-5': True,
                              'o3': True, 'o4-mini': True, 'gpt-3.5-turbo': False, 'gpt-4': False, 'gpt-4-0613': False,
                              'o1-mini': False, 'o3-mini': False, 'gpt-4-1106-preview': None, 'chatgpt-4o-latest': None})

    def test_other_providers(self):
        self.check('anthropic', {'claude-sonnet-4-5': True, 'claude-2.1': False, 'claude-instant-1.2': False,
                                 'something-else': None})
        self.check('gemini', {'gemini-2.5-flash': True, 'gemma-3-27b': None})
        self.check('mistral', {'pixtral-large-latest': True, 'mistral-large-2512': True, 'mistral-small-2506': True,
                               'codestral-latest': None, 'mistral-tiny': None})

    def test_unknown_provider_is_unknown(self):
        self.assertIsNone(capabilities.table_vision('nope', 'gpt-4o'))


class DecisionTests(SimpleTestCase):
    def decide(self, model, probes=None):
        return capabilities.supports_vision('openai', model, probes)

    def test_api_wins_over_a_probe_and_the_table(self):
        model = {'id': 'm', 'vision': False, 'vision_source': 'api'}
        self.assertEqual(self.decide(model, {'m': {'state': 'yes'}}), {'state': 'no', 'source': 'api'})

    def test_probe_wins_over_the_table_in_both_directions(self):
        table_yes = {'id': 'm', 'vision': True, 'vision_source': 'table'}
        table_no = {'id': 'm', 'vision': False, 'vision_source': 'table'}
        self.assertEqual(self.decide(table_yes, {'m': {'state': 'no'}}), {'state': 'no', 'source': 'probe'})
        self.assertEqual(self.decide(table_no, {'m': {'state': 'yes'}}), {'state': 'yes', 'source': 'probe'})

    def test_table_then_unknown(self):
        self.assertEqual(self.decide({'id': 'm', 'vision': True, 'vision_source': 'table'}), {'state': 'yes', 'source': 'table'})
        self.assertEqual(self.decide({'id': 'm', 'vision': None, 'vision_source': None}), {'state': 'unknown', 'source': None})

    def test_a_probe_for_another_model_or_a_garbage_probe_is_ignored(self):
        unknown = {'id': 'm', 'vision': None, 'vision_source': None}
        self.assertEqual(self.decide(unknown, {'other': {'state': 'yes'}})['state'], 'unknown')
        self.assertEqual(self.decide(unknown, {'m': {'state': 'maybe'}})['state'], 'unknown')
        self.assertEqual(self.decide(unknown, {'m': 'yes'})['state'], 'unknown')

    def test_a_model_saved_before_the_source_existed_counts_as_table(self):
        legacy = {'id': 'm', 'vision': True}
        self.assertEqual(self.decide(legacy), {'state': 'yes', 'source': 'table'})
        self.assertEqual(self.decide(legacy, {'m': {'state': 'no'}}), {'state': 'no', 'source': 'probe'})


class ProbeImageTests(SimpleTestCase):
    def test_png_with_a_six_digit_code_that_changes(self):
        codes = set()
        for _ in range(6):
            data, code = probe.make_probe_image()
            self.assertRegex(code, r'^\d{6}$')
            image = Image.open(io.BytesIO(data))
            self.assertEqual((image.format, image.size), ('PNG', probe.IMAGE_SIZE))
            self.assertLess(len(data), 50_000)
            self.assertGreater(len(set(image.convert('L').getdata())), 1)  # du texte est bien dessiné
            codes.add(code)
        self.assertGreater(len(codes), 1)

    def test_answer_matching(self):
        self.assertTrue(probe.answer_matches('REF 123456', '123456'))
        self.assertTrue(probe.answer_matches('Le texte est : REF 12 34 56.', '123456'))
        self.assertFalse(probe.answer_matches('REF 123450', '123456'))
        self.assertFalse(probe.answer_matches("Je ne vois pas d'image", '123456'))
        self.assertFalse(probe.answer_matches(None, '123456'))


@override_settings(LLM_CONFIG_ENCRYPTION_KEY=Fernet.generate_key().decode())
class ListingSourceTests(TestCase):
    def test_anthropic_declared_and_table_sources(self):
        configure('anthropic', models=[
            {'id': 'claude-a', 'capabilities': {'image_input': {'supported': False}}},
            {'id': 'claude-b'}, {'id': 'weird-model'}])
        by_id = {m['id']: m for m in LLMConfig.load().detected_models}
        self.assertEqual((by_id['claude-a']['vision'], by_id['claude-a']['vision_source']), (False, 'api'))
        self.assertEqual((by_id['claude-b']['vision'], by_id['claude-b']['vision_source']), (True, 'table'))
        self.assertEqual((by_id['weird-model']['vision'], by_id['weird-model']['vision_source']), (None, None))


@override_settings(LLM_CONFIG_ENCRYPTION_KEY=Fernet.generate_key().decode())
class ProbeVisionTests(TestCase):
    CODE = '482915'

    def setUp(self):
        cache.clear()
        self.admin = get_user_model().objects.create_user(username='probe-admin', email='probe@x.io')
        configure('anthropic', models=[{'id': 'weird-a'}, {'id': 'weird-b'}, {'id': 'claude-old'}])
        fixed = patch.object(probe, 'make_probe_image', return_value=(b'PNG', self.CODE))
        fixed.start()
        self.addCleanup(fixed.stop)

    def run_probe(self, response, model='weird-a'):
        with patch('requests.post', return_value=response) as post:
            return service.probe_vision(model, self.admin), post

    def state(self, model='weird-a'):
        config = LLMConfig.load()
        return service.vision_of(config, next(m for m in config.detected_models if m['id'] == model))

    def test_unknown_model_is_unknown_until_tested(self):
        self.assertEqual(self.state(), {'state': 'unknown', 'source': None})
        with self.assertRaises(LLMConfigError) as ctx:
            service.assign_model('weird-a', 'ocr', self.admin)
        self.assertEqual(ctx.exception.code, 'vision_untested')
        self.assertFalse(service.has_credentials(require_vision=True, site_only=True, feature='ocr'))

    def test_reading_the_code_marks_the_model_as_vision_capable(self):
        result, post = self.run_probe(anthropic_ok(f'REF {self.CODE}'))
        self.assertEqual((result['state'], result['detail']), ('yes', 'read'))
        self.assertEqual(self.state(), {'state': 'yes', 'source': 'probe'})
        sent = post.call_args.kwargs['json']
        self.assertEqual(sent['model'], 'weird-a')
        self.assertEqual([block['type'] for block in sent['messages'][0]['content']], ['image', 'text'])
        self.assertLessEqual(sent['max_tokens'], service.PROBE_MAX_TOKENS)

    def test_a_probed_model_opens_the_ocr_gate(self):
        self.assertFalse(service.has_credentials(require_vision=True, site_only=True, feature='ocr'))
        self.run_probe(anthropic_ok(self.CODE))
        self.assertEqual(service.assign_model('weird-a', 'ocr', self.admin)['assigned'], [{'feature': 'ocr', 'model': 'weird-a'}])
        self.assertTrue(service.has_credentials(require_vision=True, site_only=True, feature='ocr'))

    def test_a_wrong_answer_marks_the_model_as_text_only(self):
        result, _ = self.run_probe(anthropic_ok('Je ne vois aucune image.'))
        self.assertEqual((result['state'], result['detail']), ('no', 'wrong_answer'))
        self.assertEqual(self.state(), {'state': 'no', 'source': 'probe'})

    def test_an_image_refused_by_the_provider_counts_as_no(self):
        with patch('requests.post', return_value=http_error(400)):
            result = service.probe_vision('weird-a', self.admin)
        self.assertEqual((result['state'], result['detail']), ('no', 'rejected'))

    def test_inconclusive_failures_are_raised_and_never_stored(self):
        for response, code in ((http_error(401), 'invalid_key'), (http_error(429), 'rate_limited'),
                               (http_error(503), 'unreachable'), (anthropic_ok('x', stop='max_tokens'), 'incomplete')):
            with self.subTest(code=code):
                with patch('requests.post', return_value=response):
                    with self.assertRaises(ProviderError) as ctx:
                        service.probe_vision('weird-b', self.admin)
                self.assertEqual(ctx.exception.code, code)
                self.assertEqual(LLMConfig.load().vision_probes, {})

    def test_only_detected_models_can_be_probed(self):
        with patch('requests.post', side_effect=AssertionError('network')):
            with self.assertRaises(LLMConfigError) as ctx:
                service.probe_vision('not-in-the-list', self.admin)
        self.assertEqual(ctx.exception.code, 'unknown_model')

    def test_probe_consumption_is_counted_under_its_own_feature(self):
        self.run_probe(anthropic_ok(self.CODE))
        row = LLMUsage.objects.get()
        self.assertEqual((row.feature, row.model, row.requests, row.errors), ('probe', 'weird-a', 1, 0))
        with patch('requests.post', return_value=http_error(400)):
            service.probe_vision('weird-b', self.admin)
        self.assertEqual(LLMUsage.objects.get(model='weird-b').errors, 1)

    def test_the_key_never_appears_in_the_result_or_the_stored_probe(self):
        result, _ = self.run_probe(anthropic_ok(self.CODE))
        self.assertNotIn('FAKE_SITE_KEY', str(result) + str(LLMConfig.load().vision_probes))

    def test_refresh_drops_probes_of_models_that_disappeared_and_keeps_the_others(self):
        self.run_probe(anthropic_ok(self.CODE), 'weird-a')
        self.run_probe(anthropic_ok(self.CODE), 'weird-b')
        with patch('requests.get') as get:
            get.return_value.status_code, get.return_value.content = 200, b'{}'
            get.return_value.json.return_value = {'data': [{'id': 'weird-a'}, {'id': 'claude-old'}], 'has_more': False}
            service.refresh_models(self.admin)
        self.assertEqual(set(LLMConfig.load().vision_probes), {'weird-a'})

    def test_replacing_the_key_keeps_probes_but_changing_provider_clears_them(self):
        self.run_probe(anthropic_ok(self.CODE))
        configure('anthropic', models=[{'id': 'weird-a'}, {'id': 'weird-b'}])
        self.assertEqual(set(LLMConfig.load().vision_probes), {'weird-a'})
        configure('openai', models=[{'id': 'gpt-4o'}, {'id': 'gpt-4o-mini'}])
        self.assertEqual(LLMConfig.load().vision_probes, {})

    def test_public_state_reports_state_and_source_per_model(self):
        self.run_probe(anthropic_ok(self.CODE))
        state = service.public_state()
        by_id = {m['id']: m for m in state['models']}
        self.assertEqual((by_id['weird-a']['vision'], by_id['weird-a']['vision_state'], by_id['weird-a']['vision_source']),
                         (True, 'yes', 'probe'))
        self.assertEqual((by_id['weird-b']['vision'], by_id['weird-b']['vision_state'], by_id['weird-b']['vision_source']),
                         (None, 'unknown', None))
        self.assertEqual(by_id['claude-old']['vision_state'], 'yes')  # table : claude-*
        self.assertNotIn('encrypted_key', str(state))
