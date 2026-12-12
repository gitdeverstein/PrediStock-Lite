"""API `/api/core/data-import/` et tâche `full_import`."""
import os
import time
from datetime import timedelta
from unittest import mock

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.catalogue.models import Product
from apps.core.jobs import execute_job
from apps.core.models import BackgroundJob
from apps.core.throttling import DataImportThrottle

from . import loading, staging, views
from .jobs import KIND
from .service import import_lock
from .test_engine import EngineCase, database_state, workbook_rows

BASE = '/api/core/data-import/'


@override_settings(FULL_IMPORT_REPLACE_ENABLED=True)
class ApiCase(EngineCase):
    def setUp(self):
        super().setUp()
        cache.clear()  # compteurs de limitation
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def upload(self, content=None, name='jeu.xlsx'):
        content = content if content is not None else self.write().read_bytes()
        return self.client.post(f'{BASE}preview/', {'file': SimpleUploadedFile(name, content)}, format='multipart')

    def launch(self, token, mode='append', **extra):
        return self.client.post(f'{BASE}execute/', {'token': token, 'mode': mode, **extra}, format='json')

    def status(self, job_id):
        return self.client.get(f'{BASE}status/{job_id}/').data['data']

    def run_import(self, mode, **extra):
        """Prévisualise, lance et exécute la tâche comme le ferait le worker. Renvoie l'état final."""
        token = self.upload().data['data']['token']
        response = self.launch(token, mode, **extra)
        self.assertEqual(response.status_code, 202, response.data)
        job_id = response.data['data']['job_id']
        execute_job(job_id)
        return self.status(job_id)

    def staged_files(self):
        return sorted(path.name for path in self.folder.glob('*.xlsx') if path.name != 'jeu.xlsx')

    def assert_error(self, response, status, code):
        self.assertEqual((response.status_code, response.data['data']['code']), (status, code), response.data)


class AccessTests(ApiCase):
    ROUTES = (('post', 'preview/'), ('post', 'execute/'), ('get', 'status/'),
              ('get', 'status/00000000-0000-0000-0000-000000000000/'),
              ('get', 'status/00000000-0000-0000-0000-000000000000/skipped/'))

    def test_administrators_only(self):
        anonymous, member = APIClient(), APIClient()
        member.force_authenticate(User.objects.create_user(username='simple', email='simple@example.invalid', password=None,
                                                      role='Utilisateur'))
        for method, route in self.ROUTES:
            with self.subTest(route):
                self.assertEqual(getattr(anonymous, method)(f'{BASE}{route}').status_code, 401)
                self.assertEqual(getattr(member, method)(f'{BASE}{route}').status_code, 403)

    def test_cookie_authentication_requires_csrf(self):
        client = APIClient(enforce_csrf_checks=True)
        client.cookies['auth_token'] = Token.objects.create(user=self.admin).key
        self.assertEqual(client.get(f'{BASE}status/').status_code, 200)
        for route in ('preview/', 'execute/'):
            response = client.post(f'{BASE}{route}', {})
            self.assertEqual(response.status_code, 403)
            self.assertIn('CSRF', str(response.data))

    def test_requests_are_throttled(self):
        with mock.patch.object(DataImportThrottle, 'rate', '1/hour', create=True):
            self.upload()
            self.assertEqual(self.upload().status_code, 429)
            self.assertEqual(self.client.get(f'{BASE}status/').status_code, 200, 'le suivi n’est pas limité')


class PreviewTests(ApiCase):
    def test_returns_a_token_and_both_summaries_without_writing(self):
        self.existing_data()
        before = database_state()
        response = self.upload()
        self.assertEqual(response.status_code, 200)
        data = response.data['data']
        self.assertEqual(data['replace']['erased']['catalogue.product'], 1)
        self.assertTrue(data['replace']['allowed'])
        self.assertEqual(data['append']['added']['Produits'], 2)
        self.assertEqual(data['append']['skipped_count'], 0)
        self.assertEqual(self.staged_files(), [f"{data['token']}.xlsx"])
        self.assertEqual(database_state(), before)

    def test_invalid_workbook_lists_the_errors_and_keeps_nothing(self):
        rows = workbook_rows()
        rows['Ventes'][0]['montant_total'] = 1
        response = self.upload(self.write(rows, 'faux.xlsx').read_bytes())
        self.assert_error(response, 400, 'invalid_workbook')
        self.assertEqual(response.data['data']['issues'][0]['sheet'], 'Ventes')
        self.assertEqual([p.name for p in self.folder.glob('*.xlsx') if p.stem not in ('jeu', 'faux')], [])

    def test_missing_oversized_or_foreign_file(self):
        self.assert_error(self.client.post(f'{BASE}preview/', {}, format='multipart'), 400, 'missing_file')
        with mock.patch.object(views, 'MAX_FILE_BYTES', 10):
            self.assert_error(self.upload(), 400, 'file_too_large')
        self.assert_error(self.upload(b'du texte'), 400, 'invalid_workbook')

    def test_replace_unavailable_when_disabled_or_without_backups(self):
        with override_settings(FULL_IMPORT_REPLACE_ENABLED=False):
            self.assertEqual(self.upload().data['data']['replace']['blocked_code'], 'replace_disabled')
        with override_settings(BACKUP_DIR=''):
            self.assertEqual(self.upload().data['data']['replace']['blocked_code'], 'backup_disabled')


class ExecuteTests(ApiCase):
    def test_append_then_skipped_list(self):
        state = self.run_import('append')
        self.assertEqual((state['status'], state['percent']), ('DONE', 100))
        self.assertEqual(state['result']['added']['Ventes'], 2)
        self.assertEqual(self.staged_files(), [], 'le fichier est supprimé après l’import')
        again = self.run_import('append')
        self.assertEqual(again['result']['added'], {})
        self.assertGreater(again['result']['skipped_count'], 0)
        self.assertNotIn('skipped', again['result'])
        response = self.client.get(f"{BASE}status/{again['job_id']}/skipped/")
        self.assertEqual(response['Content-Type'], 'text/csv; charset=utf-8')
        lines = response.content.decode('utf-8-sig').splitlines()
        self.assertEqual(len(lines), again['result']['skipped_count'] + 1)
        self.assertIn('Ventes;2;VT-T1;Déjà présent.', lines)

    def test_replace_needs_the_confirmation_word(self):
        self.existing_data()
        token = self.upload().data['data']['token']
        self.assert_error(self.launch(token, 'replace'), 400, 'confirmation_required')
        self.assert_error(self.launch(token, 'replace', confirmation='effacer'), 400, 'confirmation_required')
        self.assertFalse(BackgroundJob.objects.exists())
        state = self.run_import('replace', confirmation='EFFACER')
        self.assertEqual(state['status'], 'DONE')
        self.assertTrue(state['result']['backup_name'].endswith('-avant-import.zip'))
        self.assertFalse(Product.objects.filter(sku='OLD').exists())

    def test_replace_refused_by_the_setting(self):
        token = self.upload().data['data']['token']
        with override_settings(FULL_IMPORT_REPLACE_ENABLED=False):
            self.assert_error(self.launch(token, 'replace', confirmation='EFFACER'), 403, 'replace_disabled')
        self.assertEqual(self.launch(token, 'append').status_code, 202)

    def test_expired_foreign_or_unknown_token(self):
        token = self.upload().data['data']['token']
        with mock.patch.object(staging.time, 'time', return_value=time.time() + staging.TOKEN_SECONDS + 1):
            self.assert_error(self.launch(token), 400, 'token_expired')
        other = APIClient()
        other.force_authenticate(User.objects.create_user(username='admin2', email='admin2@example.invalid', password=None,
                                                     role='Administrateur'))
        response = other.post(f'{BASE}execute/', {'token': token, 'mode': 'append'}, format='json')
        self.assert_error(response, 400, 'token_expired')
        self.assert_error(self.launch('0' * 32), 400, 'token_expired')
        self.assertEqual(self.launch('../../settings').status_code, 400)

    def test_one_import_at_a_time(self):
        first, second = (self.upload().data['data']['token'] for _ in range(2))
        job_id = self.launch(first).data['data']['job_id']
        self.assert_error(self.launch(second), 409, 'import_running')
        self.assert_error(self.launch(first), 409, 'import_running')
        execute_job(job_id)
        with import_lock():  # la commande en ligne est en train d'importer
            self.assert_error(self.launch(second), 409, 'import_running')
        self.assertEqual(self.launch(second).status_code, 202)

    def test_current_job_can_be_found_again_after_a_reload(self):
        self.assertIsNone(self.client.get(f'{BASE}status/').data['data']['job'])
        job_id = self.launch(self.upload().data['data']['token']).data['data']['job_id']
        job = self.client.get(f'{BASE}status/').data['data']['job']
        self.assertEqual((job['job_id'], job['status'], job['mode']), (job_id, 'QUEUED', 'append'))
        execute_job(job_id)
        self.assertIsNone(self.client.get(f'{BASE}status/').data['data']['job'])

    def test_waiting_and_lost_jobs(self):
        job_id = self.launch(self.upload().data['data']['token']).data['data']['job_id']
        self.assertFalse(self.status(job_id)['waiting_worker'])
        jobs = BackgroundJob.objects.filter(pk=job_id)
        jobs.update(created_at=timezone.now() - timedelta(minutes=1))
        self.assertTrue(self.status(job_id)['waiting_worker'])
        jobs.update(created_at=timezone.now() - timedelta(hours=1))
        state = self.status(job_id)
        self.assertEqual(state['status'], 'FAILED')
        self.assertIn('qcluster', state['message'])

    def test_rights_and_setting_are_checked_again_when_the_job_runs(self):
        for change in ('demoted', 'disabled'):
            with self.subTest(change):
                token = self.upload().data['data']['token']
                job_id = self.launch(token, 'replace', confirmation='EFFACER').data['data']['job_id']
                if change == 'demoted':
                    User.objects.filter(pk=self.admin.pk).update(role='Utilisateur')
                    execute_job(job_id)
                    User.objects.filter(pk=self.admin.pk).update(role='Administrateur')
                else:
                    with override_settings(FULL_IMPORT_REPLACE_ENABLED=False):
                        execute_job(job_id)
                self.assertEqual(self.status(job_id)['status'], 'FAILED')
        self.assertFalse(Product.objects.exists())
        self.assertEqual(self.archives(), [])

    def test_failure_reports_the_cause_and_changes_nothing(self):
        self.existing_data()
        products = list(Product.objects.values_list('sku', 'current_stock'))
        with mock.patch.object(loading, 'record_movement', side_effect=RuntimeError('panne simulée')):
            state = self.run_import('replace', confirmation='EFFACER')
        self.assertEqual((state['status'], state['step']), ('FAILED', None))
        self.assertIn('panne simulée', state['message'])
        self.assertEqual(list(Product.objects.values_list('sku', 'current_stock')), products)

    def test_progress_is_readable_while_running(self):
        seen = []
        real = staging.write_progress

        def record(token, step, percent):
            real(token, step, percent)
            seen.append((step, percent, staging.read_progress(token)['step']))

        with mock.patch.object(staging, 'write_progress', record):
            self.run_import('replace', confirmation='EFFACER')
        self.assertEqual([step for step, _, _ in seen][:3], ['validation', 'sauvegarde', 'suppression'])
        self.assertEqual(seen[-1], ('insertion', 95, 'insertion'))
        self.assertEqual([p for _, p, _ in seen], sorted(p for _, p, _ in seen))

    def test_actions_are_audited(self):
        with self.assertLogs('predistock.dataimport.audit', 'INFO') as logs:
            self.run_import('append')
        text = '\n'.join(logs.output)
        for event in ('apercu utilisateur', 'import_demande', 'import complet'):
            self.assertIn(event, text)


class SafetyNetTests(ApiCase):
    def test_skipped_list_cannot_carry_a_spreadsheet_formula(self):
        item = {'sheet': 'Produits', 'row': 2, 'key': '=HYPERLINK("http://example.invalid")', 'reason': 'Déjà présent.'}
        job = BackgroundJob.objects.create(owner=self.admin, kind=KIND, status='DONE', result={'skipped': [item]})
        content = self.client.get(f'{BASE}status/{job.pk}/skipped/').content.decode('utf-8-sig')
        self.assertIn("'=HYPERLINK", content)

    def test_purge_removes_abandoned_files_and_keeps_those_of_an_active_import(self):
        abandoned, active, recent = staging.new_token(), staging.new_token(), staging.new_token()
        old = time.time() - staging.PURGE_SECONDS - 60
        for token in (abandoned, active, recent):
            staging.workbook_path(token).write_bytes(b'x')
        for token in (abandoned, active):
            os.utime(staging.workbook_path(token), (old, old))
        staging.purge(keep={active})
        self.assertEqual([staging.workbook_path(token).exists() for token in (abandoned, active, recent)],
                         [False, True, True])
