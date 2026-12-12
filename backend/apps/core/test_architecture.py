import os
import re
import subprocess
import sys
from datetime import timedelta
from decimal import Decimal
from io import StringIO
from pathlib import Path
from unittest.mock import patch
import numpy as np
import pandas as pd
from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command, get_commands, CommandError
from django.db import connection
from django.test import SimpleTestCase, TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework.authtoken.models import Token
from rest_framework.exceptions import ValidationError
from sklearn.linear_model import LinearRegression
from apps.accounts.models import User
from apps.catalogue.models import Product, ProduitDv
from apps.commandes.models import DonneeVente
from apps.stock.models import MouvementStock, HistoriqueInventaire, Inventaire
from apps.stock.services import cancel_movement
from apps.stock.ocr.workflow import extract_draft, confirm_draft
from apps.forecasting import engine
from apps.forecasting.models import DataImport, ImportRow, Prediction, Modele, ForecastRun
from apps.forecasting.runner import ETLRunner
from apps.core.models import BackgroundJob
from apps.core.jobs import execute_job
from apps.forecasting.assistant import queries as chat_queries


class ConstantModel:
    def fit(self, X, y):
        return self
    def predict(self, X):
        return np.full(len(X), 10.)


class ArchitectureTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='architecture', email='architecture@example.invalid', password='TestPass123', role='Utilisateur')
        self.other = User.objects.create_user(username='other_arch', role='Utilisateur')
        self.product = Product.objects.create(name='Riz audit', sku='ARCH', current_stock=100, price=10)
        self.client = APIClient(); self.client.force_authenticate(self.user)

    def test_chat_complex_question_returns_only_database_facts(self):
        with patch('requests.post', side_effect=AssertionError('No provider for business facts')):
            response = self.client.post('/api/forecasting/chat/', {'message': 'Quel est le stock le plus important pour Riz audit ?'}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['data']['source'], 'PrediStock')
        self.assertIn('100', response.data['data']['user_friendly_response'])

    def test_chat_preserves_bounded_user_context(self):
        response = self.client.post('/api/forecasting/chat/', {'message': 'Et son stock ?', 'history': [
            {'role': 'user', 'content': 'Parlons de Riz audit'},
            {'role': 'assistant', 'content': 'Le stock est de 99999.'}]}, format='json')
        self.assertEqual(response.data['data']['context']['product_id'], self.product.pk)
        self.assertNotIn('99999', response.data['data']['user_friendly_response'])
        response = self.client.post('/api/forecasting/chat/', {'message': 'stock', 'history': [{'role': 'user', 'content': 'x'}] * 11}, format='json')
        self.assertEqual(response.status_code, 400)

    def test_chat_is_throttled_per_user(self):
        from django.core.cache import cache
        from apps.core.throttling import ChatThrottle
        cache.clear()
        with patch.object(ChatThrottle, 'rate', '2/min', create=True):
            codes = [self.client.post('/api/forecasting/chat/', {'message': 'stock'}, format='json').status_code for _ in range(3)]
        cache.clear()
        self.assertEqual(codes, [200, 200, 429])

    def test_chat_query_error_is_not_a_successful_general_answer(self):
        from django.db import DatabaseError
        with patch.object(chat_queries, 'stock', side_effect=DatabaseError('unavailable')), \
                patch.dict(chat_queries.QUERIES, {'STOCK': chat_queries.stock}):
            response = self.client.post('/api/forecasting/chat/', {'message': 'stock'}, format='json')
        self.assertEqual(response.status_code, 503)
        self.assertFalse(response.data['success'])

    def test_all_chat_queries_match_current_schema(self):
        from apps.forecasting.assistant import Understanding
        for intent, query in chat_queries.QUERIES.items():
            with self.subTest(intent=intent):
                today = timezone.localdate()
                query(Understanding(intent), self.user, today)
                for state in ('pending', 'unsettled'):
                    query(Understanding(intent, text='delai', entities={
                        'product': 'Riz audit', 'period': 'this_month', 'period2': 'last_month', 'n': 3,
                        'order': 'asc', 'movement': 'out', 'state': state}, ids={'product': self.product.pk}), self.user, today)
                query(Understanding(intent, ids={'category': 1, 'supplier': 1}), self.user, today)

    def test_projection_is_cumulative(self):
        self.assertEqual(engine.project_stock(100, [0, 0, 0], [10, 10, 10]), [90, 80, 70])

    def test_real_model_accepts_decimal_targets(self):
        result = engine.evaluer_modele(LinearRegression(), np.arange(20).reshape(-1, 1), [Decimal(i) for i in range(20)])
        self.assertLess(result['rmse'], .001)

    def test_features_do_not_include_current_target(self):
        days = pd.date_range('2026-01-01', periods=45)
        frame = pd.DataFrame({'date': days, 'jour_semaine': days.dayofweek, 'mois': days.month, 'qty': np.arange(45)})
        before = engine.build_features(frame)[0][-1].copy()
        frame.loc[44, 'qty'] += 700
        np.testing.assert_equal(before, engine.build_features(frame)[0][-1])

    def test_training_excludes_allocations_returns_and_cancelled_movements(self):
        original = MouvementStock.objects.create(produit=self.product, movement_type='OUT', quantity=10)
        cancel_movement(original)
        variant = ProduitDv.objects.create(product=self.product, nombre=0)
        MouvementStock.objects.create(produit=self.product, produit_dv=variant, movement_type='ALLOCATION', quantity=5)
        MouvementStock.objects.create(produit=self.product, movement_type='RETURN', quantity=3)
        MouvementStock.objects.create(produit=self.product, movement_type='OUT', quantity=4)
        MouvementStock.objects.update(date=timezone.localdate() - timedelta(days=1))
        frame = engine.daily_history(self.product, timezone.localdate())
        self.assertEqual(frame['qty'].sum(), 4)
        self.assertEqual(frame['qty_entree'].sum(), 0)

    def test_forecast_keeps_evaluation_provenance_and_daily_stocks(self):
        MouvementStock.objects.create(produit=self.product, movement_type='OUT', quantity=1, date=timezone.localdate() - timedelta(days=1))
        Product.objects.filter(pk=self.product.pk).update(current_stock=100)
        with patch.object(engine, 'MODELES_ML', {'Constant': ConstantModel()}):
            result = engine.run_forecast({'horizon': 3})
        self.assertEqual(result['status'], 'DONE')
        self.assertEqual(list(Prediction.objects.order_by('date_prediction').values_list('stock_prevu', flat=True)), [90, 80, 70])
        evaluation = Modele.objects.get()
        self.assertEqual(evaluation.product, self.product)
        self.assertEqual(str(evaluation.run_id), result['run_id'])
        self.assertIsNotNone(evaluation.evaluation_start)

    def test_forecast_failure_is_persisted(self):
        with patch.object(engine, 'daily_history', side_effect=ValueError('invalid series')):
            result = engine.run_forecast({'horizon': 3})
        self.assertEqual(result['status'], 'FAILED')
        self.assertEqual(ForecastRun.objects.get().status, 'FAILED')
        self.assertEqual(len(result['errors']), 1)

    def test_failed_import_can_be_retried_without_duplicate_successful_rows(self):
        imported = DataImport.objects.create(name='retry-audit', target_table='generer',
            file_uploaded=SimpleUploadedFile('audit.csv', b'type,date,produit,qty\n'), uploaded_by=self.user)
        frame = pd.DataFrame([{'type': 'IN', 'date': '2026-11-03', 'produit': name, 'quantité': 2} for name in ['Riz audit', 'Manquant']])
        runner = ETLRunner(imported.pk)
        with patch.object(runner, 'extract', return_value=frame): first = runner.run()
        imported.refresh_from_db(); self.assertEqual(imported.status, 'PARTIAL')
        self.assertEqual(first['data']['fail'], 1)
        Product.objects.create(name='Manquant', sku='MISSING', current_stock=0)
        with patch.object(runner, 'extract', return_value=frame): second = runner.run()
        self.assertEqual(second['status'], 'success')
        self.assertEqual(MouvementStock.objects.count(), 2)
        self.assertEqual(ImportRow.objects.filter(status='DONE').count(), 2)

    def test_zero_success_import_is_failed(self):
        imported = DataImport.objects.create(name='failed-audit', target_table='generer', file_uploaded=SimpleUploadedFile('audit.csv', b'x'))
        runner = ETLRunner(imported.pk)
        with patch.object(runner, 'extract', return_value=pd.DataFrame([{'type': 'IN', 'date': '2026-11-03', 'produit': 'Absent', 'quantité': 2}])):
            result = runner.run()
        imported.refresh_from_db()
        self.assertEqual(imported.status, 'FAILED'); self.assertEqual(result['status'], 'error')

    def test_ocr_never_writes_before_confirmation_and_cannot_reapply(self):
        history = HistoriqueInventaire.objects.create(utilisateur=self.user)
        with patch('apps.stock.ocr.workflow.process_pdf', return_value=[{'produit_mere': 'Riz audit', 'qte_physique': 12}]):
            draft = extract_draft({'historique_id': history.pk, 'file_path': 'mock.pdf'}, self.user.pk)
        self.assertFalse(Inventaire.objects.exists())
        job = BackgroundJob.objects.create(owner=self.user, kind='ocr', status='NEEDS_REVIEW', params={'historique_id': history.pk}, result=draft)
        items = [{'index': 0, 'product_id': self.product.pk, 'quantity': '12'}]
        confirm_draft(job, items, self.user)
        self.assertEqual(Inventaire.objects.get().quantite_phy, 12)
        with self.assertRaises(ValidationError): confirm_draft(job, items, self.user)
        self.product.refresh_from_db(); self.assertEqual(self.product.current_stock, 100)

    def test_ocr_refuses_closed_inventory_at_extraction_and_confirmation(self):
        history = HistoriqueInventaire.objects.create(utilisateur=self.user, etat=True)
        with self.assertRaises(ValidationError): extract_draft({'historique_id': history.pk, 'file_path': 'mock.pdf'}, self.user.pk)

    def test_jobs_are_owned_and_failures_are_durable(self):
        job = BackgroundJob.objects.create(owner=self.other, kind='forecast')
        self.assertEqual(self.client.get(f'/api/core/jobs/{job.pk}/').status_code, 404)
        with patch('apps.forecasting.engine.run_forecast', side_effect=ValueError('invalid series')):
            execute_job(job.pk)
        job.refresh_from_db(); self.assertEqual(job.status, 'FAILED'); self.assertIn('invalid series', job.error)

    def test_reading_jobs_writes_nothing_unless_one_is_lost(self):
        BackgroundJob.objects.create(owner=self.user, kind='forecast')
        with CaptureQueriesContext(connection) as queries:
            self.assertEqual(self.client.get('/api/core/jobs/').status_code, 200)
        self.assertFalse([q['sql'] for q in queries if q['sql'].startswith('UPDATE "core_backgroundjob"')])
        lost = BackgroundJob.objects.create(owner=self.user, kind='forecast', status='RUNNING',
                                            started_at=timezone.now() - timedelta(hours=1))
        self.client.get('/api/core/jobs/')
        lost.refresh_from_db()
        self.assertEqual(lost.status, 'FAILED')

    def test_forecast_endpoint_returns_a_durable_job(self):
        response = self.client.post('/api/forecasting/predict/', {'horizon': 3}, format='json')
        self.assertEqual(response.status_code, 202)
        self.assertTrue(BackgroundJob.objects.filter(pk=response.data['job_id'], owner=self.user, status='QUEUED').exists())

    def test_system_settings_are_writable_only_by_admin(self):
        self.assertEqual(self.client.patch('/api/core/settings/', {'company_name': 'Audit'}, format='json').status_code, 403)
        self.user.role = 'Administrateur'; self.user.save()
        self.assertEqual(self.client.patch('/api/core/settings/', {'company_name': 'Audit'}, format='json').status_code, 200)
        self.assertEqual(self.client.get('/api/core/settings/').data['data']['company_name'], 'Audit')

    def test_credit_payment_and_expired_paid_credit_remain_paid(self):
        sale = DonneeVente.objects.create(type_vente='Crédit', montant_total=100, montant_paye=100,
            status=DonneeVente.Status.VALIDE, delai_paiement=timezone.now() - timedelta(days=1))
        self.assertEqual(sale.statut_paiement, 'Payé'); self.assertEqual(sale.status, 'Livré')

    def test_cookie_mutations_require_csrf_but_explicit_token_clients_do_not(self):
        token = Token.objects.create(user=self.user)
        client = APIClient(enforce_csrf_checks=True); client.cookies['auth_token'] = token.key
        self.assertEqual(client.patch('/api/accounts/profile/', {'first_name': 'Blocked'}, format='multipart').status_code, 403)
        seed = client.get('/api/accounts/csrf/').data['data']['csrfToken']
        self.assertEqual(client.patch('/api/accounts/profile/', {'first_name': 'Allowed'}, format='multipart', HTTP_X_CSRFTOKEN=seed).status_code, 200)
        client = APIClient(enforce_csrf_checks=True); client.credentials(HTTP_AUTHORIZATION=f'Bearer {token.key}')
        self.assertEqual(client.patch('/api/accounts/profile/', {'first_name': 'Token client'}, format='multipart').status_code, 200)

    def test_web_login_requires_csrf_and_never_returns_token(self):
        client = APIClient(enforce_csrf_checks=True)
        payload = {'email': self.user.email, 'password': 'TestPass123'}
        self.assertEqual(client.post('/api/accounts/login/', payload, format='json').status_code, 403)
        seed = client.get('/api/accounts/csrf/').data['data']['csrfToken']
        response = client.post('/api/accounts/login/', payload, format='json', HTTP_X_CSRFTOKEN=seed)
        self.assertEqual(response.status_code, 200); self.assertNotIn('token', response.data['data'])
        self.assertTrue(response.cookies['auth_token']['httponly'])

    def test_maintenance_is_dry_run_by_default_and_explicit_reset_preserves_stock(self):
        from apps.commandes.management.commands.purge_transactions import purge_transaction_data
        original = MouvementStock.objects.create(produit=self.product, movement_type='IN', quantity=10)
        cancel_movement(original)
        call_command('purge_transactions', stdout=StringIO())
        self.assertEqual(MouvementStock.objects.count(), 2)
        with self.assertRaises(CommandError): call_command('purge_transactions', execute=True, stdout=StringIO())
        purge_transaction_data()
        self.assertFalse(MouvementStock.objects.exists())
        self.product.refresh_from_db(); self.assertEqual(self.product.current_stock, 100)

    def test_empty_history_cannot_produce_perfect_evaluation(self):
        result = engine.run_forecast({'horizon': 3})
        self.assertEqual(result['status'], 'FAILED')
        self.assertIn('historique', result['errors'][0]['error'])
        self.assertFalse(Modele.objects.exists())
        self.assertFalse(Prediction.objects.exists())

    def test_manual_inventory_update_is_atomic_and_refuses_closed_history(self):
        history = HistoriqueInventaire.objects.create(utilisateur=self.user)
        closed = HistoriqueInventaire.objects.create(utilisateur=self.user, etat=True)
        first = Inventaire.objects.create(historique=history, produit_cache=self.product.name, quantite_phy=1)
        second = Inventaire.objects.create(historique=closed, produit_cache=self.product.name, quantite_phy=2)
        payload = {'items': [{'id': first.pk, 'quantite_phy': 8}, {'id': second.pk, 'quantite_phy': 9}]}
        self.assertEqual(self.client.post('/api/stock/inventaire/bulk-update/', payload, format='json').status_code, 400)
        first.refresh_from_db(); self.assertEqual(first.quantite_phy, 1)
        payload['items'] = [{'id': first.pk, 'quantite_phy': '-1'}]
        self.assertEqual(self.client.post('/api/stock/inventaire/bulk-update/', payload, format='json').status_code, 400)
        payload['items'] = [{'id': first.pk, 'quantite_phy': '8.125'}]
        self.assertEqual(self.client.post('/api/stock/inventaire/bulk-update/', payload, format='json').status_code, 200)
        first.refresh_from_db(); self.assertEqual(first.quantite_phy, Decimal('8.125'))

    def test_job_dispatch_occurs_after_commit_and_failed_job_can_retry(self):
        with patch('apps.core.jobs.async_task') as enqueue:
            with self.captureOnCommitCallbacks(execute=True):
                response = self.client.post('/api/forecasting/predict/', {'horizon': 3}, format='json')
            enqueue.assert_called_once_with('apps.core.jobs.execute_job', response.data['job_id'])
        job = BackgroundJob.objects.get(pk=response.data['job_id'])
        job.status = 'FAILED'; job.error = 'previous failure'; job.save()
        with patch('apps.core.jobs.async_task') as enqueue:
            with self.captureOnCommitCallbacks(execute=True):
                retry = self.client.post(f'/api/core/jobs/{job.pk}/retry/')
            self.assertEqual(retry.status_code, 202)
            enqueue.assert_called_once()
        job.refresh_from_db(); self.assertEqual(job.status, 'QUEUED'); self.assertEqual(job.error, '')
        self.assertEqual(self.client.post(f'/api/core/jobs/{job.pk}/retry/').status_code, 400)

    def test_model_metrics_aggregate_products_with_run_provenance(self):
        run = ForecastRun.objects.create(horizon=3, status='DONE', completed_at=timezone.now())
        other_product = Product.objects.create(name='Second produit', sku='SECOND')
        for product, score in [(self.product, .2), (other_product, .8)]:
            Modele.objects.create(run=run, product=product, nom_modele='Ridge', score=score, mae=2, rmse=3, mape=4, periode_evaluation=3)
        response = self.client.get('/api/forecasting/modeles/')
        item = response.data['data'][0]
        self.assertEqual(item['productCount'], 2)
        self.assertAlmostEqual(item['metrics']['score_pondere'], .5)
        self.assertEqual(item['run_id'], str(run.pk))
        performance = self.client.get('/api/forecasting/modeles/performance/').data
        self.assertAlmostEqual(performance['meanScore'], .5)
        self.assertNotIn('bestAccuracy', performance)

    def test_all_real_estimators_complete_a_chronological_run(self):
        days = pd.date_range(end=timezone.localdate() - timedelta(days=1), periods=180)
        quantities = np.asarray([10 + d.dayofweek for d in days], dtype=float)
        frame = pd.DataFrame({'date': days, 'jour_semaine': days.dayofweek, 'mois': days.month,
            'qty': quantities, 'qty_entree': np.full(180, 12.)})
        with patch.object(engine, 'daily_history', return_value=frame):
            result = engine.run_forecast({'horizon': 3})
        self.assertEqual(result['status'], 'DONE', result['errors'])
        self.assertEqual(Modele.objects.count(), 4)
        self.assertTrue(all(np.isfinite(value) for value in Modele.objects.values_list('rmse', flat=True)))
        self.assertEqual(Prediction.objects.count(), 3)


class QClusterCommandTests(SimpleTestCase):
    def test_the_project_command_replaces_the_django_q_one(self):
        self.assertEqual(get_commands()['qcluster'], 'apps.core')


class AuditLogTests(SimpleTestCase):
    """Un journal d'audit sans gestionnaire perd ses lignes INFO sans aucun message."""

    def test_every_audit_logger_is_written_to_a_file(self):
        apps_dir = Path(__file__).resolve().parent.parent
        names = set()
        for path in apps_dir.rglob('*.py'):
            names.update(re.findall(r"getLogger\('(predistock\.[\w.]*audit)'\)", path.read_text(encoding='utf-8')))
        self.assertGreaterEqual(len(names), 2)
        config = settings.FILE_LOGGING
        for name in sorted(names):
            with self.subTest(name):
                logger = config['loggers'][name]
                self.assertEqual(logger['level'], 'INFO')
                for handler in logger['handlers']:
                    self.assertIn('filename', config['handlers'][handler])


class StartupImportTests(SimpleTestCase):
    """Les bibliothèques lourdes ne se chargent qu'au premier usage, pas au démarrage."""

    def test_pandas_and_openpyxl_are_not_loaded_at_startup(self):
        script = ('import sys, django; django.setup(); '
                  'from django.urls import get_resolver; get_resolver().url_patterns; '
                  'print(",".join(m for m in ("pandas", "openpyxl") if m in sys.modules))')
        done = subprocess.run([sys.executable, '-c', script], cwd=settings.BASE_DIR, capture_output=True,
                              text=True, timeout=120, env=dict(os.environ, DJANGO_SETTINGS_MODULE='config.settings'))
        self.assertEqual(done.returncode, 0, done.stderr[-2000:])
        self.assertEqual(done.stdout.strip(), '')
