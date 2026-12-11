"""Règles fines de compréhension du chat, hors corpus (aucune base lue)."""
from datetime import date

from django.test import SimpleTestCase

from apps.forecasting.assistant import NameIndex, understand
from apps.forecasting.assistant.periods import bounds

INDEX = NameIndex.from_rows(
    products=[(1, 'Produit 01'), (2, 'Produit 02'), (3, 'Huile de palme 1 L'), (4, 'Huile de palme 2 L'), (5, 'Eau Vive 1,5 L')],
    suppliers=[(1, 'Boissons Star')],
    categories=[(1, 'Boissons')],
)


class NameMatchingTests(SimpleTestCase):
    def test_conversation_words_never_name_a_product(self):
        for message in ('liste des produits', 'le produit le plus vendu', 'stock des articles'):
            with self.subTest(message=message):
                self.assertNotIn('product', understand(message, index=INDEX).entities)

    def test_generic_name_cited_in_full_is_found(self):
        self.assertEqual(understand('stock produit 02', index=INDEX).ids, {'product': 2})

    def test_single_typo_on_a_partial_name_is_rejected(self):
        self.assertNotIn('product', understand('quel fournisseur livre le plus vite ?', index=INDEX).entities)

    def test_number_in_the_message_separates_close_names(self):
        self.assertEqual(understand('stock huile de palme 2 L', index=INDEX).ids, {'product': 4})

    def test_same_score_names_are_reported_as_ambiguous(self):
        understood = understand('stock huile de palme', index=INDEX)
        self.assertEqual(sorted(understood.ambiguous['product']), ['Huile de palme 1 L', 'Huile de palme 2 L'])

    def test_full_supplier_name_hides_the_category_inside_it(self):
        understood = understand('achats chez Boissons Star', index=INDEX)
        self.assertEqual(understood.ids, {'supplier': 1})


class FollowUpTests(SimpleTestCase):
    def test_assistant_turns_are_never_read(self):
        history = [{'role': 'user', 'content': 'bonjour'}, {'role': 'assistant', 'content': 'stock Produit 01 : 99999'}]
        self.assertNotIn('product', understand('et son stock ?', history, INDEX).entities)

    def test_follow_up_keeps_intent_and_replaces_the_product(self):
        history = [{'role': 'user', 'content': 'stock produit 01'}]
        understood = understand('et pour produit 02 ?', history, INDEX)
        self.assertEqual((understood.intent, understood.ids), ('STOCK', {'product': 2}))

    def test_product_id_from_the_page_feeds_a_follow_up(self):
        understood = understand('et sa prévision ?', [], INDEX, product_id=3)
        self.assertEqual((understood.intent, understood.ids), ('PREDICTION', {'product': 3}))

    def test_message_without_follow_up_marker_ignores_history(self):
        history = [{'role': 'user', 'content': 'stock produit 01'}]
        self.assertNotIn('product', understand('produits en rupture', history, INDEX).entities)


class PeriodBoundsTests(SimpleTestCase):
    TODAY = date(2026, 3, 11)  # mercredi

    def test_relative_periods(self):
        expected = {
            'today': (date(2026, 3, 11), date(2026, 3, 11)),
            'this_week': (date(2026, 3, 9), date(2026, 3, 15)),
            'last_week': (date(2026, 3, 2), date(2026, 3, 8)),
            'last_month': (date(2026, 2, 1), date(2026, 2, 28)),
            'last_7_days': (date(2026, 3, 5), date(2026, 3, 11)),
            'next_10_days': (date(2026, 3, 11), date(2026, 3, 21)),
            'since_monday': (date(2026, 3, 9), date(2026, 3, 11)),
        }
        for code, value in expected.items():
            with self.subTest(code=code):
                self.assertEqual(bounds(code, self.TODAY), value)

    def test_a_month_not_yet_begun_is_last_years(self):
        self.assertEqual(bounds('month:12', self.TODAY), (date(2025, 12, 1), date(2025, 12, 31)))
        self.assertEqual(bounds('month:2', self.TODAY), (date(2026, 2, 1), date(2026, 2, 28)))

    def test_january_last_month_is_previous_december(self):
        self.assertEqual(bounds('last_month', date(2026, 1, 5)), (date(2025, 12, 1), date(2025, 12, 31)))

    def test_unknown_code_has_no_bounds(self):
        self.assertIsNone(bounds('month:13', self.TODAY))
        self.assertIsNone(bounds(None, self.TODAY))
