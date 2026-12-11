"""Vue d'ensemble de la fiabilité (page « Modèles IA ») : erreur relative, verdict, algorithmes, échecs."""
from datetime import timedelta

from django.test import SimpleTestCase, TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.catalogue.models import Product
from apps.forecasting import engine, overview
from apps.forecasting.models import ForecastRun, Modele, Prediction
from apps.stock.models import MouvementStock

OVERVIEW_URL = '/api/forecasting/modeles/overview/'


class PureRulesTests(SimpleTestCase):
    def test_levels_follow_thresholds_and_guards(self):
        cases = [
            (0.10, 0.50, 100, ('reliable', 'within_threshold')),
            (0.30, 0.90, 100, ('reliable', 'within_threshold')),
            (0.40, 0.90, 100, ('watch', 'within_threshold')),
            (0.50, 0.90, 100, ('watch', 'within_threshold')),
            (0.60, 0.90, 100, ('unreliable', 'above_threshold')),
            (0.10, 0.10, 100, ('unreliable', 'not_better_than_naive')),   # pas mieux que la prévision naïve
            (0.10, 0.05, 100, ('unreliable', 'not_better_than_naive')),
            (0.10, 0.50, 5, ('indicative', 'low_volume')),                # trop peu de ventes
            (None, None, 0, ('unavailable', 'no_sales')),
        ]
        for wape, naive, sales, expected in cases:
            with self.subTest(wape=wape, naive=naive, sales=sales):
                self.assertEqual(overview.reliability_level(wape, naive, sales), expected)

    def test_wape_is_undefined_without_sales(self):
        self.assertIsNone(overview.compute_wape(3.0, 0))
        self.assertAlmostEqual(overview.compute_wape(3.0, 30.0), 0.1)

    def test_failure_reasons_are_coded_not_translated(self):
        self.assertEqual(overview.failure_code('Aucun historique d’entrée ou de sortie exploitable sur les 180 derniers jours.'), 'no_history')
        self.assertEqual(overview.failure_code('Historique insuffisant pour une évaluation.'), 'insufficient_history')
        self.assertEqual(overview.failure_code('autre'), 'other')
        self.assertEqual(overview.failure_code(None), 'other')


class OverviewApiTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='overview', email='overview@example.invalid', password='TestPass123', role='Utilisateur')
        self.client = APIClient(); self.client.force_authenticate(self.user)
        self.product = Product.objects.create(name='Riz', sku='RIZ', current_stock=100000, price=10)
        self.today = timezone.localdate()
        self.start = self.today - timedelta(days=3)
        self.end = self.today - timedelta(days=1)

    def sell(self, product, day, quantity):
        return MouvementStock.objects.create(produit=product, movement_type='OUT', quantity=quantity, date=day)

    def window_sales(self, product, window_quantity, previous_quantity):
        for offset in range(3):
            self.sell(product, self.start + timedelta(days=offset), window_quantity)
            if previous_quantity:
                self.sell(product, self.start + timedelta(days=offset - 7), previous_quantity)

    def make_run(self, status='DONE', completed=True, errors=None, products=1):
        run = ForecastRun.objects.create(horizon=3, status=status, errors=errors or [], product_count=products,
                                         completed_at=timezone.now() if completed else None)
        return run

    def evaluate(self, run, product, name, mae, chosen=False, rmse=1.0, mape=10.0, score=0.5):
        Modele.objects.create(run=run, product=product, nom_modele=name, mae=mae, rmse=rmse, mape=mape, score=score,
                              periode_evaluation=3, evaluation_start=self.start, evaluation_end=self.end)
        if chosen:
            Prediction.objects.create(run=run, product=product, date_prediction=self.today + timedelta(days=1),
                                      horizon=1, modele_utilise=name)

    def get(self):
        response = self.client.get(OVERVIEW_URL)
        self.assertEqual(response.status_code, 200)
        return response.data

    def test_requires_authentication(self):
        self.assertIn(APIClient().get(OVERVIEW_URL).status_code, (401, 403))

    def test_without_any_run_everything_is_empty(self):
        data = self.get()
        self.assertIsNone(data['run']); self.assertIsNone(data['reliability']); self.assertIsNone(data['last_attempt'])
        self.assertEqual(data['algorithms'], [])

    def test_a_failed_attempt_is_visible_even_when_an_older_run_is_shown(self):
        self.window_sales(self.product, 10, 5)
        run = self.make_run(); self.evaluate(run, self.product, 'Ridge', 1.0, chosen=True)
        ForecastRun.objects.filter(pk=run.pk).update(created_at=timezone.now() - timedelta(hours=1))
        ForecastRun.objects.create(horizon=3, status='FAILED', completed_at=timezone.now())
        data = self.get()
        self.assertEqual(data['last_attempt']['status'], 'FAILED')
        self.assertEqual(data['run']['id'], str(run.pk))   # l'ancienne exécution reste affichée, mais l'échec est signalé

    def test_only_a_failed_attempt_gives_no_run_but_a_status(self):
        ForecastRun.objects.create(horizon=3, status='FAILED', completed_at=timezone.now())
        data = self.get()
        self.assertIsNone(data['run']); self.assertEqual(data['last_attempt']['status'], 'FAILED')

    def test_relative_error_is_absolute_error_over_sales_of_the_evaluated_window(self):
        self.window_sales(self.product, 10, 5)      # 30 vendus sur la fenêtre, 15 la semaine d'avant
        run = self.make_run(); self.evaluate(run, self.product, 'Ridge', 1.0, chosen=True)
        reliability = self.get()['reliability']
        self.assertAlmostEqual(reliability['wape'], 3 / 30)           # MAE 1 × 3 jours / 30 vendus
        self.assertAlmostEqual(reliability['naive_wape'], 15 / 30)    # |10 - 5| × 3 jours / 30
        self.assertEqual(reliability['window_sales'], 30)
        self.assertEqual(reliability['level'], 'reliable')
        self.assertAlmostEqual(reliability['error_per_product_day'], 1.0)

    def test_not_beating_the_naive_forecast_is_never_reliable(self):
        self.window_sales(self.product, 10, 10)     # ventes parfaitement régulières : la prévision naïve est exacte
        run = self.make_run(); self.evaluate(run, self.product, 'Ridge', 1.0, chosen=True)
        reliability = self.get()['reliability']
        self.assertEqual((reliability['level'], reliability['reason']), ('unreliable', 'not_better_than_naive'))

    def test_watch_and_unreliable_levels(self):
        self.window_sales(self.product, 10, 0)      # naïve : 100 % d'erreur
        for mae, expected in ((4.0, 'watch'), (6.0, 'unreliable')):
            Modele.objects.all().delete(); Prediction.objects.all().delete(); ForecastRun.objects.all().delete()
            self.evaluate(self.make_run(), self.product, 'Ridge', mae, chosen=True)   # 12/30 = 40 %, 18/30 = 60 %
            with self.subTest(mae=mae):
                self.assertEqual(self.get()['reliability']['level'], expected)

    def test_few_sales_make_the_verdict_indicative(self):
        for offset in range(3):
            self.sell(self.product, self.start + timedelta(days=offset), 1)   # 3 unités seulement
        self.evaluate(self.make_run(), self.product, 'Ridge', 0.1, chosen=True)
        self.assertEqual(self.get()['reliability']['level'], 'indicative')

    def test_no_sales_in_the_window_makes_the_verdict_unavailable(self):
        self.evaluate(self.make_run(), self.product, 'Ridge', 0.1, chosen=True)
        reliability = self.get()['reliability']
        self.assertEqual(reliability['level'], 'unavailable'); self.assertIsNone(reliability['wape'])

    def test_cancelled_movements_are_not_counted_as_sales(self):
        self.window_sales(self.product, 10, 5)
        cancelled = self.sell(self.product, self.start, 100)
        MouvementStock.objects.create(produit=self.product, movement_type='IN', quantity=100, date=self.start, annule=cancelled)
        self.evaluate(self.make_run(), self.product, 'Ridge', 1.0, chosen=True)
        self.assertEqual(self.get()['reliability']['window_sales'], 30)

    def test_algorithms_are_sorted_by_relative_error_and_expose_the_chosen_count(self):
        other = Product.objects.create(name='Sucre', sku='SUC', current_stock=100000, price=5)
        self.window_sales(self.product, 10, 5); self.window_sales(other, 10, 5)
        run = self.make_run(products=2)
        for product in (self.product, other):
            self.evaluate(run, product, 'Ridge', 1.0, chosen=True)
            self.evaluate(run, product, 'XGBoost', 4.0)
            self.evaluate(run, product, 'LightGBM', 2.0)
        algorithms = self.get()['algorithms']
        self.assertEqual([item['name'] for item in algorithms], ['Ridge', 'LightGBM', 'XGBoost'])
        self.assertEqual([item['chosen_count'] for item in algorithms], [2, 0, 0])
        self.assertEqual([item['is_best'] for item in algorithms], [True, False, False])
        self.assertAlmostEqual(algorithms[0]['wape'], 6 / 60)
        self.assertEqual(algorithms[0]['products'], 2)

    def test_ties_are_all_marked_best(self):
        self.window_sales(self.product, 10, 5)
        run = self.make_run()
        for name in ('Ridge', 'XGBoost'):
            self.evaluate(run, self.product, name, 1.0)
        self.assertEqual([item['is_best'] for item in self.get()['algorithms']], [True, True])

    def test_partial_run_lists_failed_products_with_coded_reasons(self):
        broken = Product.objects.create(name='Sans historique', sku='NOH', current_stock=0, price=1)
        Product.objects.create(name='Archivé', sku='OLD', current_stock=0, price=1, is_active=False)
        self.window_sales(self.product, 10, 5)
        run = self.make_run(status='PARTIAL', errors=[{'product_id': broken.pk, 'error': 'Aucun historique d’entrée ou de sortie exploitable sur les 180 derniers jours.'}])
        self.evaluate(run, self.product, 'Ridge', 1.0, chosen=True)
        payload = self.get()['run']
        self.assertEqual(payload['status'], 'PARTIAL')
        self.assertEqual((payload['products_evaluated'], payload['products_failed'], payload['products_total']), (1, 1, 2))
        self.assertEqual(payload['failures'], [{'product_id': broken.pk, 'name': 'Sans historique', 'reason': 'no_history'}])
        self.assertFalse(payload['failures_truncated'])
        self.assertEqual((payload['evaluation_days'], payload['evaluation_start'], payload['evaluation_end']),
                         (3, self.start.isoformat(), self.end.isoformat()))

    def test_listed_failures_are_capped(self):
        errors = [{'product_id': index, 'error': 'x'} for index in range(1, overview.MAX_LISTED_FAILURES + 6)]
        self.evaluate(self.make_run(status='PARTIAL', errors=errors), self.product, 'Ridge', 1.0, chosen=True)
        payload = self.get()['run']
        self.assertEqual(len(payload['failures']), overview.MAX_LISTED_FAILURES)
        self.assertTrue(payload['failures_truncated']); self.assertEqual(payload['products_failed'], len(errors))

    def test_query_count_does_not_grow_with_the_number_of_products(self):
        run = self.make_run(products=12)
        for index in range(12):
            product = Product.objects.create(name=f'P{index}', sku=f'P{index}', current_stock=100000, price=1)
            self.window_sales(product, 10, 5)
            for name in ('Ridge', 'XGBoost'):
                self.evaluate(run, product, name, 1.0, chosen=name == 'Ridge')
        with self.assertNumQueries(7):
            self.client.get(OVERVIEW_URL)

    def test_relative_error_matches_what_the_engine_really_evaluated(self):
        """Recoupement : exécution réelle du moteur sur des mouvements, puis comparaison avec un recalcul indépendant."""
        product = Product.objects.create(name='Recoupement', sku='REC', current_stock=100000, price=2)
        for offset in range(1, 180):
            day = self.today - timedelta(days=offset)
            self.sell(product, day, 4 + (day.weekday() % 3) + (offset % 5))
            if offset % 10 == 0:
                MouvementStock.objects.create(produit=product, movement_type='IN', quantity=40, date=day)
        Product.objects.filter(pk=self.product.pk).update(is_active=False)
        result = engine.run_forecast({'horizon': 7})
        self.assertEqual(result['status'], 'DONE', result['errors'])
        run = ForecastRun.objects.get(pk=result['run_id'])
        payload = self.get()
        self.assertEqual(payload['run']['evaluation_days'], 7)
        # Recalcul indépendant des ventes des 7 derniers jours complets.
        frame = engine.daily_history(product, self.today)
        expected_sales = float(frame['qty'].iloc[-7:].sum())
        self.assertAlmostEqual(payload['reliability']['window_sales'], expected_sales)
        chosen = Prediction.objects.filter(run=run, product=product).values_list('modele_utilise', flat=True).first()
        mae = Modele.objects.get(run=run, product=product, nom_modele=chosen).mae
        self.assertAlmostEqual(payload['reliability']['wape'], mae * 7 / expected_sales)
        self.assertEqual(sum(item['chosen_count'] for item in payload['algorithms']), 1)
