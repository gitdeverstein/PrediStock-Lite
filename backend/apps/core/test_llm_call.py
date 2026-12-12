"""Lot (b) de la configuration IA : appels via `call_llm`, lecture des tokens, suivi de la consommation,
branchement du chat et de l'OCR. Aucun appel réseau : `requests.post` / `requests.get` sont simulés."""
import datetime
import json
import os
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import requests
from cryptography.fernet import Fernet
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import DatabaseError
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.llm import generate as gen
from apps.core.llm import service, usage
from apps.core.llm.models import LLMConfig, LLMUsage
from apps.core.llm.providers import ProviderError
from apps.core.llm.service import LLMCallError, LLMConfigError
from apps.stock.ocr import providers as ocr

KEY = 'sk-FAKE_SITE_KEY_for_tests_0123456789'
ENV_KEY = 'ENV-KEY-for-tests-0123456789'


def post_ok(payload):
    response = MagicMock()
    response.status_code, response.content = 200, b'{}'
    response.json.return_value = payload
    return response


def http_error(status):
    response = MagicMock()
    response.raise_for_status.side_effect = requests.HTTPError('boom', response=SimpleNamespace(status_code=status))
    return response


def gemini_ok(text='ok', prompt=10, candidates=5, total=15, finish='STOP'):
    return post_ok({'candidates': [{'finishReason': finish, 'content': {'parts': [
        {'text': 'secret thought', 'thought': True}, {'text': text}]}}],
        'usageMetadata': {'promptTokenCount': prompt, 'candidatesTokenCount': candidates, 'totalTokenCount': total}})


def anthropic_ok(text='ok', stop='end_turn', usage_=None):
    return post_ok({'content': [{'type': 'text', 'text': text}], 'stop_reason': stop,
                    'usage': {'input_tokens': 7, 'output_tokens': 3} if usage_ is None else usage_})


def completions_ok(text='ok', finish='stop', prompt=11, completion=4):
    return post_ok({'choices': [{'finish_reason': finish, 'message': {'content': text}}],
                    'usage': {'prompt_tokens': prompt, 'completion_tokens': completion, 'total_tokens': prompt + completion}})


class GenerateTests(TestCase):
    def call(self, provider, response, **kwargs):
        with patch('requests.post', return_value=response) as post:
            result = gen.generate(provider, KEY, 'm-1', 'hello', **kwargs)
        return result, post.call_args

    def test_gemini_request_and_usage(self):
        result, call = self.call('gemini', gemini_ok(), image=(b'IMG', 'image/png'), json_output=True,
                                 max_output_tokens=300, temperature=0, timeout=6.0)
        self.assertEqual(call.args[0], gen.GEMINI_URL.format(model='m-1'))
        self.assertEqual(call.kwargs['headers']['x-goog-api-key'], KEY)
        self.assertNotIn(KEY, call.args[0])
        self.assertEqual((call.kwargs['timeout'], call.kwargs['allow_redirects']), (6.0, False))
        parts = call.kwargs['json']['contents'][0]['parts']
        self.assertIn('inlineData', parts[0])
        self.assertEqual(parts[1], {'text': 'hello'})
        self.assertEqual(call.kwargs['json']['generationConfig'],
                         {'responseMimeType': 'application/json', 'temperature': 0, 'maxOutputTokens': 300})
        # Sans réflexion : le total (15) moins l'entrée (10) égale les candidats (5).
        self.assertEqual(result, {'text': 'ok', 'input_tokens': 10, 'output_tokens': 5, 'rate_limits': {}})

    def test_gemini_counts_thinking_tokens_in_the_output(self):
        result, _ = self.call('gemini', gemini_ok(prompt=10, candidates=5, total=40))
        self.assertEqual((result['input_tokens'], result['output_tokens']), (10, 30))

    def test_gemini_incomplete_generation(self):
        with patch('requests.post', return_value=gemini_ok(finish='MAX_TOKENS')):
            with self.assertRaises(ProviderError) as ctx:
                gen.generate('gemini', KEY, 'm', 'p')
        self.assertEqual(ctx.exception.code, 'incomplete')

    def test_anthropic_request_and_usage(self):
        result, call = self.call('anthropic', anthropic_ok(), image=(b'IMG', 'image/jpeg'))
        self.assertEqual(call.args[0], gen.ANTHROPIC_URL)
        self.assertEqual(call.kwargs['headers']['x-api-key'], KEY)
        self.assertEqual(call.kwargs['headers']['anthropic-version'], '2023-06-01')
        body = call.kwargs['json']
        self.assertEqual(body['max_tokens'], gen.ANTHROPIC_DEFAULT_MAX_TOKENS)
        self.assertEqual([block['type'] for block in body['messages'][0]['content']], ['image', 'text'])
        self.assertEqual(result, {'text': 'ok', 'input_tokens': 7, 'output_tokens': 3, 'rate_limits': {}})

    def test_anthropic_cut_short(self):
        with patch('requests.post', return_value=anthropic_ok(stop='max_tokens')):
            with self.assertRaises(ProviderError) as ctx:
                gen.generate('anthropic', KEY, 'm', 'p')
        self.assertEqual(ctx.exception.code, 'incomplete')

    def test_mistral_request_and_usage(self):
        result, call = self.call('mistral', completions_ok(), json_output=True, max_output_tokens=50, temperature=0)
        body = call.kwargs['json']
        self.assertEqual(call.args[0], gen.MISTRAL_URL)
        self.assertEqual(call.kwargs['headers']['Authorization'], f'Bearer {KEY}')
        self.assertEqual((body['max_tokens'], body['temperature']), (50, 0))
        self.assertEqual(body['response_format'], {'type': 'json_object'})
        self.assertEqual(body['messages'][0]['content'], 'hello')
        self.assertEqual(result, {'text': 'ok', 'input_tokens': 11, 'output_tokens': 4, 'rate_limits': {}})

    def test_mistral_content_in_chunks_and_image(self):
        response = post_ok({'choices': [{'finish_reason': 'stop', 'message': {'content': [
            {'type': 'text', 'text': 'a'}, {'type': 'text', 'text': 'b'}]}}], 'usage': {}})
        result, call = self.call('mistral', response, image=(b'I', 'image/png'))
        self.assertEqual(result['text'], 'ab')
        content = call.kwargs['json']['messages'][0]['content']
        self.assertEqual(content[1]['image_url']['url'], 'data:image/png;base64,SQ==')

    def test_openai_never_sends_temperature_and_uses_max_completion_tokens(self):
        _, call = self.call('openai', completions_ok(), max_output_tokens=80, temperature=0)
        body = call.kwargs['json']
        self.assertEqual(call.args[0], gen.OPENAI_URL)
        self.assertNotIn('temperature', body)
        self.assertNotIn('max_tokens', body)
        self.assertEqual(body['max_completion_tokens'], 80)

    def test_missing_or_absurd_usage_counts_zero(self):
        for usage_ in ({}, {'input_tokens': True, 'output_tokens': -5}, {'input_tokens': '12', 'output_tokens': None}):
            result, _ = self.call('anthropic', anthropic_ok(usage_=usage_))
            self.assertEqual((result['input_tokens'], result['output_tokens']), (0, 0))

    def test_error_codes(self):
        cases = ((requests.Timeout(f'slow {KEY}'), 'timeout'), (requests.ConnectionError(f'refused {KEY}'), 'unreachable'),
                 (http_error(401), 'invalid_key'), (http_error(403), 'invalid_key'), (http_error(429), 'rate_limited'),
                 (http_error(503), 'unreachable'), (post_ok(['not', 'an', 'object']), 'bad_response'),
                 (post_ok({}), 'bad_response'))
        for provider in gen.GENERATORS:
            for failure, code in cases:
                patcher = patch('requests.post', side_effect=failure) if isinstance(failure, Exception) \
                    else patch('requests.post', return_value=failure)
                with self.subTest(provider=provider, code=code), patcher:
                    with self.assertRaises(ProviderError) as ctx:
                        gen.generate(provider, KEY, 'm', 'p')
                self.assertEqual(ctx.exception.code, code)
                self.assertNotIn(KEY, str(ctx.exception))
                self.assertIsNone(ctx.exception.__cause__)

    def test_gemini_400_means_invalid_key(self):
        with patch('requests.post', return_value=http_error(400)):
            with self.assertRaises(ProviderError) as ctx:
                gen.generate('gemini', KEY, 'm', 'p')
        self.assertEqual(ctx.exception.code, 'invalid_key')

    def test_redirect_is_not_followed(self):
        response = post_ok({})
        response.status_code = 302
        with patch('requests.post', return_value=response):
            with self.assertRaises(ProviderError) as ctx:
                gen.generate('openai', KEY, 'm', 'p')
        self.assertEqual(ctx.exception.code, 'bad_response')

    def test_unknown_provider(self):
        with self.assertRaises(ProviderError):
            gen.generate('http://evil.example', KEY, 'm', 'p')


def configure(provider='anthropic', models=None, select=None, ocr=None):
    """Enregistre une config du site avec des modèles simulés (appel de liste simulé)."""
    models = models or [{'id': 'claude-vis', 'capabilities': {'image_input': {'supported': True}}},
                        {'id': 'claude-text', 'capabilities': {'image_input': {'supported': False}}}]
    payload = {'data': models, 'has_more': False}
    response = MagicMock()
    response.status_code, response.content = 200, b'{}'
    response.json.return_value = payload
    admin = get_user_model().objects.get_or_create(username='cfg-admin', defaults={'email': 'cfg@x.io'})[0]
    with patch('requests.get', return_value=response):
        service.save_key(provider, KEY, admin)
        if select:
            service.assign_model(select, 'chat', admin)
        if ocr:
            service.assign_model(ocr, 'ocr', admin)


@override_settings(LLM_CONFIG_ENCRYPTION_KEY=Fernet.generate_key().decode())
class CallLlmTests(TestCase):
    def setUp(self):
        cache.clear()

    def rows(self):
        return list(LLMUsage.objects.all())

    def test_nothing_configured_never_touches_the_network(self):
        with patch('requests.post', side_effect=AssertionError('network')):
            with self.assertRaises(LLMCallError) as ctx:
                service.call_llm('chat', 'hi')
        self.assertEqual(ctx.exception.code, 'not_configured')
        self.assertEqual(self.rows(), [])

    def test_site_config_wins_over_the_environment_fallback(self):
        configure(select='claude-text')
        with patch('requests.post', return_value=anthropic_ok('from site')) as post:
            result = service.call_llm('chat', 'hi', fallback=('gemini', ENV_KEY, 'gemini-env'))
        self.assertEqual((result.text, result.source, result.provider, result.model),
                         ('from site', 'site', 'anthropic', 'claude-text'))
        self.assertEqual(post.call_args.args[0], gen.ANTHROPIC_URL)
        row = self.rows()[0]
        self.assertEqual((row.provider, row.model, row.feature, row.requests, row.errors, row.input_tokens, row.output_tokens),
                         ('anthropic', 'claude-text', 'chat', 1, 0, 7, 3))
        self.assertEqual(row.day, timezone.localdate())
        self.assertIsNotNone(row.last_used_at)

    def test_environment_fallback_when_the_site_has_nothing(self):
        with patch('requests.post', return_value=gemini_ok('from env')) as post:
            result = service.call_llm('chat', 'hi', fallback=('gemini', ENV_KEY, 'gemini-env'))
        self.assertEqual((result.source, result.provider), ('env', 'gemini'))
        self.assertEqual(post.call_args.kwargs['headers']['x-goog-api-key'], ENV_KEY)
        self.assertEqual(self.rows()[0].provider, 'gemini')

    def test_site_config_without_a_chosen_model_is_ignored(self):
        configure()  # deux modèles, aucun choisi
        with patch('requests.post', side_effect=AssertionError('network')):
            with self.assertRaises(LLMCallError):
                service.call_llm('chat', 'hi')

    def test_vision_gate(self):
        image = (b'IMG', 'image/png')
        configure(select='claude-text')  # déclaré sans lecture d'image
        with patch('requests.post', side_effect=AssertionError('network')):
            with self.assertRaises(LLMCallError) as ctx:
                service.call_llm('ocr', 'x', image=image, require_vision=True, site_only=True)
        self.assertEqual(ctx.exception.code, 'not_configured')
        with patch('requests.post', return_value=gemini_ok()) as post:  # le repli reste permis hors site_only
            result = service.call_llm('ocr', 'x', image=image, require_vision=True, fallback=('gemini', ENV_KEY, 'g'))
        self.assertEqual(result.source, 'env')
        post.assert_called_once()
        service.assign_model('claude-vis', 'ocr', get_user_model().objects.first())
        with patch('requests.post', return_value=anthropic_ok()):
            self.assertEqual(service.call_llm('ocr', 'x', image=image, require_vision=True, site_only=True).model,
                             'claude-vis')

    def test_unknown_vision_never_counts_as_vision(self):
        configure('mistral', models=[{'id': 'mistral-small', 'capabilities': {'completion_chat': True}}])
        self.assertFalse(service.has_credentials(require_vision=True, site_only=True, feature='ocr'))
        self.assertTrue(service.has_credentials())

    def test_failures_are_counted_and_only_controlled_errors_escape(self):
        configure(select='claude-text')
        for failure, code in ((requests.Timeout(KEY), 'timeout'), (http_error(401), 'invalid_key'), (post_ok({}), 'bad_response')):
            patcher = patch('requests.post', side_effect=failure) if isinstance(failure, Exception) \
                else patch('requests.post', return_value=failure)
            with self.subTest(code=code), patcher:
                with self.assertRaises(LLMCallError) as ctx:
                    service.call_llm('chat', 'hi')
            self.assertEqual(ctx.exception.code, code)
            self.assertNotIn(KEY, str(ctx.exception))
        row = self.rows()[0]
        self.assertEqual((row.requests, row.errors, row.input_tokens, row.output_tokens), (3, 3, 0, 0))

    def test_same_day_calls_share_one_row_and_features_are_separate(self):
        configure(select='claude-vis', ocr='claude-vis')
        with patch('requests.post', return_value=anthropic_ok()):
            for feature in ('chat', 'chat', 'ocr'):
                service.call_llm(feature, 'hi')
        by_feature = {row.feature: row for row in self.rows()}
        self.assertEqual({k: (v.requests, v.input_tokens, v.output_tokens) for k, v in by_feature.items()},
                         {'chat': (2, 14, 6), 'ocr': (1, 7, 3)})

    def test_timeout_and_output_are_capped(self):
        configure(select='claude-text')
        with patch('apps.core.llm.service.generate', return_value={'text': 'x', 'input_tokens': 0, 'output_tokens': 0}) as g:
            service.call_llm('chat', 'hi', timeout=9999, max_output_tokens=10**6)
        self.assertEqual(g.call_args.kwargs['timeout'], service.MAX_TIMEOUT)
        self.assertEqual(g.call_args.kwargs['max_output_tokens'], service.MAX_OUTPUT_TOKENS)

    def test_recording_failure_never_breaks_the_call(self):
        configure(select='claude-text')
        with patch('requests.post', return_value=anthropic_ok('fine')), \
                patch.object(LLMUsage.objects, 'get_or_create', side_effect=DatabaseError('down')):
            self.assertEqual(service.call_llm('chat', 'hi').text, 'fine')

    def test_unreadable_key_falls_back_to_the_environment(self):
        configure(select='claude-text')
        with override_settings(LLM_CONFIG_ENCRYPTION_KEY=Fernet.generate_key().decode()):
            self.assertFalse(service.has_credentials())
            with patch('requests.post', return_value=gemini_ok()):
                self.assertEqual(service.call_llm('chat', 'hi', fallback=('gemini', ENV_KEY, 'g')).source, 'env')


class UsageSummaryTests(TestCase):
    def add(self, days_ago, provider='gemini', model='m1', feature='chat', requests_count=1, tokens_in=10, tokens_out=5,
            errors=0, latency=100):
        LLMUsage.objects.create(day=timezone.localdate() - datetime.timedelta(days=days_ago), provider=provider,
                                model=model, feature=feature, requests=requests_count, input_tokens=tokens_in,
                                output_tokens=tokens_out, errors=errors, latency_ms_total=latency,
                                last_used_at=timezone.now())

    def test_periods(self):
        self.add(0)
        self.add(6, model='m2', tokens_in=100, tokens_out=50)
        self.add(7, model='m3')   # hors des 7 jours
        self.add(29, model='m4')  # dans les 30 jours
        self.add(30, model='m5')  # hors des 30 jours
        seven, thirty = usage.usage_summary(7), usage.usage_summary(30)
        self.assertEqual([m['model'] for m in seven['by_model']], ['m2', 'm1'])  # trié par tokens
        self.assertEqual(seven['totals']['requests'], 2)
        self.assertEqual(sorted(m['model'] for m in thirty['by_model']), ['m1', 'm2', 'm3', 'm4'])
        self.assertEqual(thirty['totals']['input_tokens'], 130)
        self.assertEqual(thirty['measured_by'], 'predistock')

    def test_totals_and_breakdowns(self):
        self.add(0, requests_count=4, errors=1, latency=400)
        self.add(1, feature='ocr', model='m1', requests_count=1, latency=200)
        summary = usage.usage_summary(7)
        self.assertEqual(summary['totals']['avg_latency_ms'], 120)  # 600 ms / 5 requêtes
        self.assertEqual(summary['totals']['errors'], 1)
        self.assertEqual({f['feature']: f['requests'] for f in summary['by_feature']}, {'chat': 4, 'ocr': 1})
        self.assertEqual([d['requests'] for d in summary['by_day']], [1, 4])
        self.assertEqual(summary['by_day'][0]['tokens'], 15)

    def test_empty(self):
        summary = usage.usage_summary(7)
        self.assertEqual(summary['totals'], {'requests': 0, 'errors': 0, 'input_tokens': 0, 'output_tokens': 0,
                                             'avg_latency_ms': None, 'last_used_at': None})
        self.assertEqual((summary['by_model'], summary['by_day']), ([], []))

    def test_purge_after_twelve_months(self):
        self.add(0)
        self.add(usage.RETENTION_DAYS - 1, model='keep')
        self.add(usage.RETENTION_DAYS + 5, model='old')
        self.assertEqual(usage.purge_old_usage(), 1)
        self.assertEqual(sorted(LLMUsage.objects.values_list('model', flat=True)), ['keep', 'm1'])

    def test_recording_purges_at_most_once_a_day(self):
        cache.clear()
        self.add(usage.RETENTION_DAYS + 5, model='old')
        usage.record_usage('chat', 'gemini', 'm1')
        self.assertFalse(LLMUsage.objects.filter(model='old').exists())
        self.add(usage.RETENTION_DAYS + 9, model='old2')
        usage.record_usage('chat', 'gemini', 'm1')
        self.assertTrue(LLMUsage.objects.filter(model='old2').exists())


@override_settings(LLM_CONFIG_ENCRYPTION_KEY=Fernet.generate_key().decode(), CHAT_LLM_ENABLED=True,
                   CHAT_LLM_DAILY_LIMIT=20, CHAT_LLM_TIMEOUT=6.0)
class IntegrationTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = get_user_model().objects.create_user(username='int-user', email='int@exemple.invalid')
        patcher = patch.dict(os.environ, {'CHAT_LLM_API_KEY': '', 'OCR_GEMINI_API_KEY': '', 'MISTRAL_API_KEY': '',
                                          'ANTHROPIC_API_KEY': '', 'OCR_PROVIDER': 'auto'})
        patcher.start()
        self.addCleanup(patcher.stop)

    def ask(self):
        client = APIClient()
        client.force_authenticate(self.user)
        return client.post('/api/forecasting/chat/', {'message': 'blabla xyz'}, format='json')

    def test_chat_uses_the_site_configuration_and_is_measured(self):
        configure('openai', models=[{'id': 'gpt-4o'}, {'id': 'gpt-4.1'}], select='gpt-4o')
        answer = completions_ok(json.dumps({'intent': 'COUNT', 'entities': {}}))
        with patch('requests.post', return_value=answer) as post:
            response = self.ask()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(post.call_args.args[0], gen.OPENAI_URL)
        self.assertNotIn('Bearer ' + ENV_KEY, str(post.call_args))
        row = LLMUsage.objects.get(feature='chat')
        self.assertEqual((row.provider, row.model, row.requests, row.input_tokens, row.output_tokens),
                         ('openai', 'gpt-4o', 1, 11, 4))

    def test_chat_without_any_key_stays_local(self):
        with patch('requests.post', side_effect=AssertionError('network')):
            self.assertEqual(self.ask().status_code, 200)
        self.assertEqual(LLMUsage.objects.count(), 0)

    def test_chat_without_the_enable_flag_ignores_the_site_configuration(self):
        configure('openai', models=[{'id': 'gpt-4o'}, {'id': 'gpt-4.1'}], select='gpt-4o')
        with override_settings(CHAT_LLM_ENABLED=False), patch('requests.post', side_effect=AssertionError('network')):
            self.assertEqual(self.ask().status_code, 200)

    def vision_config(self):
        configure(select='claude-vis', ocr='claude-vis')

    def test_auto_ocr_uses_a_vision_capable_site_model(self):
        self.vision_config()
        with patch.dict(os.environ, {'MISTRAL_API_KEY': 'legacy'}), \
                patch('requests.post', return_value=anthropic_ok('[]')) as post, \
                patch.object(ocr, '_ocr_with_mistral', side_effect=AssertionError('legacy')) as legacy:
            self.assertEqual(ocr._ocr_page_vision(b'IMG', 'image/png'), [])
        legacy.assert_not_called()
        self.assertEqual(post.call_args.args[0], gen.ANTHROPIC_URL)
        self.assertEqual(LLMUsage.objects.get(feature='ocr').requests, 1)

    def test_auto_ocr_skips_a_text_only_site_model(self):
        configure(select='claude-text')
        with patch.dict(os.environ, {'MISTRAL_API_KEY': 'legacy'}), \
                patch('requests.post', side_effect=AssertionError('site')), \
                patch.object(ocr, '_ocr_with_mistral', return_value=['legacy-row']) as legacy:
            self.assertEqual(ocr._ocr_page_vision(b'IMG'), ['legacy-row'])
        legacy.assert_called_once()
        self.assertEqual(LLMUsage.objects.count(), 0)

    def test_auto_ocr_falls_back_when_the_site_call_fails(self):
        self.vision_config()
        with patch.dict(os.environ, {'MISTRAL_API_KEY': 'legacy'}), \
                patch('requests.post', side_effect=requests.Timeout()), \
                patch.object(ocr, '_ocr_with_mistral', return_value=['legacy-row']):
            self.assertEqual(ocr._ocr_page_vision(b'IMG'), ['legacy-row'])
        row = LLMUsage.objects.get(feature='ocr')
        self.assertEqual((row.requests, row.errors), (1, 1))

    def test_auto_ocr_reports_a_site_failure_when_nothing_else_is_configured(self):
        self.vision_config()
        with patch('requests.post', side_effect=requests.Timeout()):
            with self.assertRaisesRegex(RuntimeError, 'configurée dans le site'):
                ocr._ocr_page_vision(b'IMG')

    def test_auto_ocr_rejects_a_malformed_site_answer(self):
        self.vision_config()
        with patch('requests.post', return_value=anthropic_ok('{"not": "a list"}')):
            with self.assertRaisesRegex(RuntimeError, 'bad_response'):
                ocr._ocr_page_vision(b'IMG')

    def test_explicit_provider_never_uses_the_site_configuration(self):
        self.vision_config()
        with patch.dict(os.environ, {'OCR_PROVIDER': 'mistral'}), \
                patch('requests.post', side_effect=AssertionError('site')), \
                patch.object(ocr, '_ocr_with_mistral', return_value=['m']) as legacy:
            self.assertEqual(ocr._ocr_page_vision(b'IMG'), ['m'])
        legacy.assert_called_once()
        self.assertEqual(LLMUsage.objects.count(), 0)


def with_headers(response, headers):
    response.headers = headers
    return response


class RateLimitHeaderTests(TestCase):
    def limits(self, provider, response):
        with patch('requests.post', return_value=response):
            return gen.generate(provider, KEY, 'm', 'p')['rate_limits']

    def test_only_quota_headers_are_kept_and_lowercased(self):
        headers = {'Anthropic-RateLimit-Requests-Remaining': '49', 'anthropic-ratelimit-tokens-reset': '2026-12-12T10:00:00Z',
                   'Retry-After': '3', 'Content-Type': 'application/json', 'Set-Cookie': 'session=SECRET',
                   'request-id': 'req_1'}
        limits = self.limits('anthropic', with_headers(anthropic_ok(), headers))
        self.assertEqual(limits, {'anthropic-ratelimit-requests-remaining': '49',
                                  'anthropic-ratelimit-tokens-reset': '2026-12-12T10:00:00Z', 'retry-after': '3'})

    def test_openai_and_mistral_headers(self):
        headers = {'x-ratelimit-limit-requests': '60', 'x-ratelimit-remaining-tokens': '149984', 'x-ratelimit-reset-requests': '1s'}
        for provider in ('openai', 'mistral'):
            self.assertEqual(self.limits(provider, with_headers(completions_ok(), dict(headers))), headers)

    def test_no_headers_means_no_limits(self):
        self.assertEqual(self.limits('gemini', gemini_ok()), {})                      # en-têtes simulés non standard
        self.assertEqual(self.limits('gemini', with_headers(gemini_ok(), {'content-type': 'x'})), {})

    def test_values_are_bounded(self):
        headers = {f'x-ratelimit-h{i}': 'v' * 200 for i in range(60)}
        limits = self.limits('openai', with_headers(completions_ok(), headers))
        self.assertEqual(len(limits), 24)
        self.assertTrue(all(len(value) == 64 for value in limits.values()))

    def test_a_429_carries_the_quota_headers(self):
        response = MagicMock()
        response.raise_for_status.side_effect = requests.HTTPError('x', response=SimpleNamespace(
            status_code=429, headers={'retry-after': '7', 'x-ratelimit-remaining-requests': '0', 'server': 'nginx'}))
        with patch('requests.post', return_value=response):
            with self.assertRaises(ProviderError) as ctx:
                gen.generate('openai', KEY, 'm', 'p')
        self.assertEqual((ctx.exception.code, ctx.exception.rate_limits),
                         ('rate_limited', {'retry-after': '7', 'x-ratelimit-remaining-requests': '0'}))


@override_settings(LLM_CONFIG_ENCRYPTION_KEY=Fernet.generate_key().decode())
class RateLimitMemoryTests(TestCase):
    def setUp(self):
        cache.clear()
        self.admin = get_user_model().objects.create_user(username='rl-admin', email='rl@x.io')

    def test_site_calls_remember_the_latest_quotas(self):
        configure(select='claude-text')
        headers = {'anthropic-ratelimit-requests-remaining': '49'}
        with patch('requests.post', return_value=with_headers(anthropic_ok(), headers)):
            service.call_llm('chat', 'hi')
        values = service.public_state()['rate_limits']
        self.assertEqual((values['supported'], values['values'], values['indicative']), (True, headers, True))
        self.assertIsNotNone(values['at'])

    def test_a_429_updates_the_quotas_too(self):
        configure(select='claude-text')
        response = MagicMock()
        response.raise_for_status.side_effect = requests.HTTPError('x', response=SimpleNamespace(
            status_code=429, headers={'retry-after': '9'}))
        with patch('requests.post', return_value=response):
            with self.assertRaises(LLMCallError):
                service.call_llm('chat', 'hi')
        self.assertEqual(service.public_state()['rate_limits']['values'], {'retry-after': '9'})

    def test_environment_calls_never_touch_the_site_quotas(self):
        configure(select='claude-text')  # modèle sans image : l'appel d'OCR part sur le repli d'environnement
        headers = {'x-ratelimit-remaining-requests': '1'}
        with patch('requests.post', return_value=with_headers(gemini_ok(), headers)):
            result = service.call_llm('ocr', 'x', image=(b'I', 'image/png'), require_vision=True,
                                      fallback=('gemini', ENV_KEY, 'g'))
        self.assertEqual(result.source, 'env')
        self.assertEqual(service.public_state()['rate_limits']['values'], {})

    def test_gemini_is_reported_as_without_quota_headers(self):
        payload = {'models': [{'name': f'models/gemini-{n}', 'supportedGenerationMethods': ['generateContent']}
                              for n in ('a', 'b')]}
        response = MagicMock(status_code=200, content=b'{}')
        response.json.return_value = payload
        with patch('requests.get', return_value=response):
            service.save_key('gemini', 'AIzaSyFAKE_KEY_FOR_TESTS_0123456789abcd', self.admin)
        rate_limits = service.public_state()['rate_limits']
        self.assertEqual((rate_limits['supported'], rate_limits['values']), (False, {}))

    def test_a_new_key_resets_the_quotas(self):
        configure(select='claude-text')
        with patch('requests.post', return_value=with_headers(anthropic_ok(), {'retry-after': '1'})):
            service.call_llm('chat', 'hi')
        configure(select='claude-text')  # remplace la clé
        self.assertEqual(service.public_state()['rate_limits']['values'], {})


@override_settings(LLM_CONFIG_ENCRYPTION_KEY=Fernet.generate_key().decode(), CHAT_LLM_ENABLED=False,
                   CHAT_LLM_DAILY_LIMIT=20, CHAT_LLM_TIMEOUT=6.0)
class ChatSwitchTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = get_user_model().objects.create_user(username='sw-user', email='sw@exemple.invalid')
        patcher = patch.dict(os.environ, {'CHAT_LLM_API_KEY': '', 'OCR_GEMINI_API_KEY': ''})
        patcher.start()
        self.addCleanup(patcher.stop)

    def ask(self):
        client = APIClient()
        client.force_authenticate(self.user)
        return client.post('/api/forecasting/chat/', {'message': 'blabla xyz'}, format='json')

    def two_models(self, select='gpt-4o'):
        configure('openai', models=[{'id': 'gpt-4o'}, {'id': 'gpt-4.1'}], select=select)

    def test_off_by_default(self):
        self.two_models()
        state = service.public_state()
        self.assertEqual((state['chat_enabled'], state['chat_active'], state['chat_forced_by_env']), (False, False, False))
        self.assertEqual(state['data_sent'], {'chat': 'question_text', 'ocr': 'document_images'})
        self.assertIsNone(state['privacy_accepted_at'])
        self.assertFalse(service.chat_ai_enabled())

    def test_enabling_requires_the_privacy_acceptance(self):
        self.two_models()
        with self.assertRaises(LLMConfigError) as ctx:
            service.set_chat_enabled(True, self.user)
        self.assertEqual(ctx.exception.code, 'privacy_not_accepted')
        self.assertFalse(service.chat_ai_enabled())
        with self.assertLogs('predistock.llm.audit', level='INFO') as logs:
            service.set_chat_enabled(True, self.user, accept_privacy=True)
        self.assertIn('action=chat_enable provider=openai', '\n'.join(logs.output))
        state = service.public_state()
        self.assertEqual((state['chat_enabled'], state['chat_active']), (True, True))
        self.assertIsNotNone(state['privacy_accepted_at'])
        self.assertEqual(LLMConfig.load().privacy_accepted_by, self.user)
        service.set_chat_enabled(False, self.user)   # couper est toujours permis
        service.set_chat_enabled(True, self.user)    # déjà accepté : pas besoin de redemander
        self.assertTrue(service.chat_ai_enabled())

    def test_switch_without_a_chosen_model_is_not_active(self):
        configure('openai', models=[{'id': 'gpt-4o'}, {'id': 'gpt-4.1'}])
        service.set_chat_enabled(True, self.user, accept_privacy=True)
        self.assertEqual((service.public_state()['chat_enabled'], service.public_state()['chat_active']), (True, False))

    def test_needs_a_configuration(self):
        with self.assertRaises(LLMConfigError) as ctx:
            service.set_chat_enabled(True, self.user, accept_privacy=True)
        self.assertEqual(ctx.exception.code, 'not_configured')

    def test_environment_variable_still_forces_it_on(self):
        self.two_models()
        with override_settings(CHAT_LLM_ENABLED=True):
            state = service.public_state()
            self.assertTrue(service.chat_ai_enabled())
            self.assertEqual((state['chat_forced_by_env'], state['chat_enabled'], state['chat_active']), (True, False, True))

    def test_chat_uses_the_site_switch_alone(self):
        self.two_models()
        with patch('requests.post', side_effect=AssertionError('network')):   # interrupteur coupé
            self.assertEqual(self.ask().status_code, 200)
        service.set_chat_enabled(True, self.user, accept_privacy=True)
        answer = completions_ok(json.dumps({'intent': 'COUNT', 'entities': {}}))
        with patch('requests.post', return_value=answer) as post:
            self.assertEqual(self.ask().status_code, 200)
        self.assertEqual(post.call_args.args[0], gen.OPENAI_URL)
        self.assertEqual(LLMUsage.objects.get(feature='chat').requests, 1)
        service.set_chat_enabled(False, self.user)
        with patch('requests.post', side_effect=AssertionError('network')):
            self.assertEqual(self.ask().status_code, 200)

    def test_changing_provider_resets_the_switch_and_the_acceptance(self):
        self.two_models()
        service.set_chat_enabled(True, self.user, accept_privacy=True)
        configure('anthropic', select='claude-text')
        state = service.public_state()
        self.assertEqual((state['provider'], state['chat_enabled'], state['privacy_accepted_at']), ('anthropic', False, None))
        with self.assertRaises(LLMConfigError):
            service.set_chat_enabled(True, self.user)

    def test_replacing_the_key_of_the_same_provider_keeps_the_switch(self):
        self.two_models()
        service.set_chat_enabled(True, self.user, accept_privacy=True)
        self.two_models()
        self.assertTrue(service.public_state()['chat_enabled'])
