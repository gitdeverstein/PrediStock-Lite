"""Réponses adaptées à la demande : ne jamais répondre à une autre question, puis dire la réponse d'abord."""
import json
from datetime import timedelta
from pathlib import Path

from django.test import SimpleTestCase
from django.utils import timezone

from apps.catalogue.models import Category, Product
from apps.commandes.models import BonCommande, ContenuDans, DonneeVente, ProduitDonneeVente
from apps.forecasting.assistant import NameIndex, responses, understand
from apps.forecasting.assistant.periods import bounds
from apps.forecasting.assistant.responses import day
from apps.forecasting.models import Recommandation

from .test_chat_answers import NNBSP, ChatFixture


class NoSilentWrongAnswerTests(ChatFixture):
    def text(self, message, **extra):
        return self.data(message, **extra)['user_friendly_response']

    def test_command_words_do_not_select_a_product(self):
        for name, sku in (('Test limite - rupture de stock', 'T-L1'), ('Test limite - sous le seuil', 'T-L2'),
                          ('Test limite - aucun mouvement', 'T-L3')):
            Product.objects.create(name=name, sku=sku, price=1, current_stock=1, stock_threshold=5,
                                   category=self.rice1.category)
        for message in ('produits en rupture', 'produits sous le seuil', 'produits sans mouvement depuis 30 jours'):
            with self.subTest(message=message):
                data = self.data(message)
                self.assertIsNone(data['context']['product_id'])
                self.assertGreater(len(data['rows']), 1)

    def test_unknown_product_is_said_not_replaced_by_the_whole_stock(self):
        cases = {'stock de licorne ?': ('licorne', 'fr'), 'vais-je manquer de licorne ?': ('licorne', 'fr'),
                 'stock of red wine': ('red wine', 'en'), 'how much flour do we have?': ('flour', 'en')}
        for message, (name, language) in cases.items():
            with self.subTest(message=message):
                data = self.data(message)
                self.assertEqual((data['kind'], data.get('rows'), data['language']), ('guidance', None, language))
                self.assertIn(f'« {name} »' if language == 'fr' else f'"{name}"', data['user_friendly_response'])

    def test_generic_wording_is_not_taken_for_an_unknown_product(self):
        for message in ('stock de tous les produits', 'valeur du stock', 'stock actuel', 'ventes du mois',
                        'fournisseur de ce produit', 'mouvements de la semaine'):
            with self.subTest(message=message):
                self.assertNotIn('Je ne trouve aucun', self.text(message))

    def test_past_year_is_refused_instead_of_answering_this_month(self):
        data = self.data('ventes en 2019')
        self.assertEqual((data['kind'], data.get('rows')), ('guidance', None))
        self.assertIn('2019', data['user_friendly_response'])

    def test_where_do_we_buy_a_product_gives_its_supplier(self):
        data = self.data('chez qui on achète le riz test 5 kg ?')
        self.assertEqual(data['context']['intent'], 'SUPPLIER')
        self.assertEqual(data['rows'][0][1], 'Grossiste test')

    def test_requests_to_change_data_are_declined(self):
        for message in ('supprime le produit riz test 5 kg', 'ajoute 10 riz test 1 kg', 'delete riz test 1 kg',
                        'peux-tu modifier le prix du savon test ?'):
            with self.subTest(message=message):
                data = self.data(message)
                self.assertEqual((data['kind'], data.get('rows')), ('guidance', None))
                self.assertRegex(data['user_friendly_response'], 'pas les modifier|not change')


class DirectAnswerTests(ChatFixture):
    """Une demande sur un seul produit reçoit une phrase : chiffre, unité, état. Pas de tableau."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        Product.objects.update(unite_mesure='pièce')

    def assert_sentence(self, message, expected, **extra):
        text = self.data(message, **extra)['user_friendly_response']
        self.assertEqual(text, expected)

    def test_stock_of_one_product(self):
        self.assert_sentence('stock riz test 5 kg',
                             'Riz test 5 kg : 2 pièces en stock, sous le seuil minimum de 5 pièces.')
        self.assert_sentence('stock riz test 1 kg', 'Riz test 1 kg : 10 pièces en stock (seuil minimum : 5 pièces).')
        self.assert_sentence('stock of huile test', 'Huile test: out of stock (minimum threshold: 5 units).')

    def test_unit_of_the_product_is_shown(self):
        Product.objects.filter(pk=self.rice1.pk).update(unite_mesure='Kg')
        self.assert_sentence('stock riz test 1 kg', 'Riz test 1 kg : 10 Kg en stock (seuil minimum : 5 Kg).')

    def test_price_question_gets_the_price(self):
        self.assert_sentence('quel est le prix du riz test 5 kg ?', f'Riz test 5 kg : 4{NNBSP}000 Ar par pièce.')
        self.assert_sentence('price of savon test', 'Savon test has no price recorded.')

    def test_yes_or_no_comes_first(self):
        cases = {
            'riz test 5 kg est-il sous le seuil ?': 'Oui : Riz test 5 kg est sous son seuil (2 pièces pour un minimum de 5 pièces).',
            'riz test 1 kg est-il sous le seuil ?': 'Non : Riz test 1 kg est au-dessus de son seuil (10 pièces, minimum 5 pièces).',
            'est-ce que huile test est en rupture ?': 'Oui : Huile test est en rupture de stock.',
            'est-ce que riz test 1 kg est en rupture ?': 'Non : Riz test 1 kg n’est pas en rupture (10 pièces en stock).',
        }
        for message, expected in cases.items():
            with self.subTest(message=message):
                self.assert_sentence(message, expected)

    def test_expected_rupture_is_announced_with_its_date(self):
        text = self.data('est-ce que riz test 5 kg est en rupture ?')['user_friendly_response']
        self.assertRegex(text, r'^Pas encore : Riz test 5 kg a 2 pièces en stock, rupture prévue le \d\d/\d\d/\d{4}\.$')

    def test_supplier_category_and_count(self):
        self.assert_sentence('fournisseur de savon test', 'Savon test vient de Grossiste test (délai annoncé : 5 jours).')
        self.assert_sentence('catégorie de savon test', 'Savon test est dans la catégorie Épicerie test.')
        self.assert_sentence('combien de produits ?', '4 produits actifs au catalogue.')

    def test_shared_first_word_asks_which_product(self):
        for name, sku in (('Riz long sac', 'T-Z1'), ('Riz long vrac', 'T-Z2'), ('Riz parfumé au détail', 'T-Z3')):
            Product.objects.create(name=name, sku=sku, price=1, current_stock=1, stock_threshold=5,
                                   category=self.rice1.category)
        data = self.data('stock de riz ?')
        self.assertEqual(data['kind'], 'clarification')
        self.assertEqual(len(data['choices']), 5)
        self.assertIn('5 produits correspondent', data['user_friendly_response'])
        data = self.data('stock riz long')
        self.assertEqual([choice['label'] for choice in data['choices']], ['Riz long sac', 'Riz long vrac'])
        self.assertEqual(self.data('stock riz long vrac')['kind'], 'facts')


class ComparisonAndPeriodTests(ChatFixture):
    def text(self, message, **extra):
        return self.data(message, **extra)['user_friendly_response']

    def test_current_month_is_compared_over_the_same_number_of_days(self):
        today = timezone.localdate()
        start, end = bounds('last_month', today)
        if start + timedelta(days=today.day) <= end:
            # Une vente du mois dernier après le même jour : elle ne doit pas compter.
            late = DonneeVente.objects.create(utilisateur=self.user, status='Livré', montant_total=90000)
            DonneeVente.objects.filter(pk=late.pk).update(date_vente=timezone.make_aware(
                timezone.datetime.combine(end, timezone.datetime.min.time())))
        current_start = today.replace(day=1)
        previous_end = min(end, start + (today - current_start))
        self.assertEqual(
            self.text('compare les ventes de ce mois et du mois dernier'),
            f'Les ventes sont en hausse de 1{NNBSP}000 Ar (+50,0\u00a0%) : 3{NNBSP}000 Ar (1 vente) du {day(current_start)} '
            f'au {day(today)}, contre 2{NNBSP}000 Ar (1 vente) du {day(start)} au {day(previous_end)}.')

    def test_did_we_sell_more_answers_yes_or_no(self):
        for message in ('on a vendu plus que le mois dernier ?', 'est-ce que les ventes ont augmenté ?'):
            with self.subTest(message=message):
                data = self.data(message)
                self.assertEqual(data['context']['intent'], 'COMPARE')
                self.assertTrue(data['user_friendly_response'].startswith('Oui : les ventes sont en hausse'))
        self.assertTrue(self.text('les ventes ont-elles baissé ?').startswith('Non : les ventes sont en hausse'))
        self.assertTrue(self.text('did we sell more than last month?').startswith('Yes: sales are up'))

    def test_sales_are_one_sentence_with_their_period(self):
        today = timezone.localdate()
        self.assertEqual(self.text("chiffre d'affaires du mois"),
                         f'Ventes livrées ce mois-ci (au {day(today)}) : 1 vente pour 3{NNBSP}000 Ar. '
                         'En attente : 1 vente (500 Ar).')

    def test_empty_answer_names_the_period(self):
        DonneeVente.objects.filter(status='Livré').update(date_vente=timezone.now() - timedelta(days=400))
        self.assertIn("aujourd'hui", self.text("combien j'ai vendu aujourd'hui ?"))

    def test_best_sellers_say_their_period(self):
        self.assertIn('depuis le début', self.text('les produits les moins vendus'))

    def test_purchases_are_one_sentence(self):
        self.assertEqual(self.text('bons de commande'),
                         f'2 bons de commande pour 8{NNBSP}000 Ar. En attente : 1 (1{NNBSP}000 Ar) ; Livré : 1 (7{NNBSP}000 Ar).')

    def test_value_of_one_product(self):
        self.assertEqual(self.text('valeur du stock de riz test 5 kg'),
                         f'Riz test 5 kg : 8{NNBSP}000 Ar en stock (2 Kg × 4{NNBSP}000 Ar).')


class ListAndAdviceTests(ChatFixture):
    def head(self, message, **extra):
        return self.data(message, **extra)['user_friendly_response'].split('\n')[0]

    def test_lists_start_with_their_real_total(self):
        cases = {
            'niveaux de stock': '4 produits : 1 en rupture, 1 sous le seuil. Les stocks les plus bas d’abord.',
            'produits sous le seuil': '2 produits sont sous leur seuil minimum.',
            'produits en rupture': '1 produit en rupture de stock, 1 autre avec une rupture prévue.',
            'liste des produits': '4 produits actifs.',
            'produits sans mouvement depuis 30 jours': '3 produits sans aucun mouvement depuis 30 jours.',
            'alertes actives': '2 alertes non résolues, les plus urgentes d’abord.',
        }
        for message, expected in cases.items():
            with self.subTest(message=message):
                self.assertEqual(self.head(message), expected)

    def test_total_counts_beyond_the_displayed_rows(self):
        for index in range(40):
            Product.objects.create(name=f'Vis numéro {index}', sku=f'T-V{index}', price=1, current_stock=1,
                                   stock_threshold=5, category=self.rice1.category)
        data = self.data('produits sous le seuil')
        self.assertTrue(data['user_friendly_response'].startswith('42 produits sont sous leur seuil minimum.'))
        self.assertEqual((len(data['rows']), data['truncated']), (30, True))
        self.assertEqual(data['user_friendly_response'].count('\n• '), 5)

    def test_forecasts_show_one_row_per_product(self):
        data = self.data('prévisions de stock')
        self.assertEqual(sorted(row[0] for row in data['rows']), ['Riz test 1 kg', 'Riz test 5 kg'])
        self.assertEqual(data['column_keys'], ['product', 'stock', 'lowest_forecast', 'rupture_date', 'status'])
        self.assertEqual(data['rows'][0][0], 'Riz test 5 kg')   # la rupture d'abord

    def test_advice_is_justified_by_stock_and_date(self):
        today = timezone.localdate()
        Recommandation.objects.create(product=self.rice5, date_prediction=today + timedelta(days=3), priority='HAUTE',
                                      quantite_suggeree=12, type_recommandation='import')
        Recommandation.objects.create(product=self.rice1, date_prediction=today, priority='MOYENNE',
                                      quantite_suggeree=1, type_recommandation='import', est_applique=True)
        data = self.data('que dois-je commander ?')
        self.assertEqual(data['column_keys'], ['product', 'suggested_qty', 'stock', 'threshold', 'threshold_date', 'priority'])
        self.assertEqual([row[0] for row in data['rows']], ['Riz test 5 kg'])   # les appliquées ne sont plus à faire
        self.assertNotIn('import', data['user_friendly_response'])
        self.assertTrue(data['user_friendly_response'].startswith('1 recommandation en attente, dont 1 de priorité haute.'))


class DeadEndTests(ChatFixture):
    def test_each_dead_end_says_which_one_and_offers_a_next_step(self):
        cases = {
            'merci': 'Avec plaisir.', 'thank you': "You're welcome.",
            'quelle est la météo demain ?': 'Cela sort de ce que je sais faire',
            'raconte-moi une blague': 'Cela sort de ce que je sais faire',
            'quel est mon bénéfice ce mois-ci ?': 'Je ne calcule ni bénéfice ni marge',
            'pourquoi ?': 'je n’en explique pas les causes', 'asdfgh': 'Je n\'ai pas compris',
        }
        for message, expected in cases.items():
            with self.subTest(message=message):
                data = self.data(message)
                self.assertEqual(data['kind'], 'guidance')
                self.assertIn(expected, data['user_friendly_response'])
                self.assertEqual(len(data['suggestions']), 3)

    def test_pending_orders_and_typo_in_revenue_are_understood(self):
        self.assertEqual(self.data('commandes en attente')['context']['intent'], 'PURCHASES')
        self.assertEqual(self.data('chifre dafaire de la semaine')['context']['intent'], 'SALES')


class ReplayRegressionTests(SimpleTestCase):
    """Défauts trouvés en rejouant les questions du diagnostic."""
    INDEX = NameIndex.from_names({'products': ['Riz test 1 kg', 'Sable fin 5 Kg', 'Sable fin 25 Kg', 'Cable USB-C 1 m']})

    def test_no_suggested_question_is_set_aside(self):
        for intent, (generic, specific) in responses.EXAMPLES.items():
            for language in ('fr', 'en'):
                for product in (None, 'Riz test 1 kg') if specific else (None,):
                    message = responses.example(intent, language, product)
                    with self.subTest(message=message):
                        self.assertIsNone(understand(message, index=self.INDEX, language=language).issue)

    def test_no_reference_question_is_taken_for_an_unknown_product(self):
        corpus = json.loads((Path(__file__).parent / 'chat_corpus.json').read_text(encoding='utf-8'))
        index = NameIndex.from_names(corpus)
        unknown = [item['q'] for item in corpus['questions']
                   if (understand(item['q'], item.get('history', []), index).issue or ('',))[0] == 'unknown_name']
        self.assertEqual(unknown, [])   # « flour » désigne la farine du catalogue

    def test_a_near_word_does_not_join_the_choices(self):
        found = understand('sable', index=self.INDEX)
        self.assertEqual(sorted(found.ambiguous['product']), ['Sable fin 25 Kg', 'Sable fin 5 Kg'])


class ReplayWordingTests(ChatFixture):
    def test_empty_stock_is_not_shown_as_merely_below_threshold(self):
        rows = self.data('niveaux de stock')['rows']
        self.assertEqual((rows[0][0], rows[0][3]), ('Huile test', 'Stock épuisé'))

    def test_one_status_is_not_repeated(self):
        self.assertEqual(self.data('commandes en attente')['user_friendly_response'],
                         f'1 bon de commande pour 1{NNBSP}000 Ar. En attente.')


class ReviewFindingTests(SimpleTestCase):
    INDEX = NameIndex.from_names({'products': ['Riz test 1 kg', 'Savon 2000'], 'categories': ['Boissons']})

    def test_ordinary_wording_is_not_an_unknown_product(self):
        for message in ('ventes de la journée', 'prix de vente moyen', 'stock de ma boutique',
                        'prévisions pour les prochaines semaines', 'ventes de ces derniers jours',
                        'sales of last quarter', 'stock of my warehouse'):
            with self.subTest(message=message):
                self.assertIsNone(understand(message, index=self.INDEX).issue)

    def test_a_period_after_the_name_does_not_hide_an_unknown_product(self):
        for message, name in (('will we run out of flour next week?', 'flour'),
                              ('vais-je manquer de licorne la semaine prochaine ?', 'licorne'),
                              ('stock de licorne en ce moment', 'licorne')):
            with self.subTest(message=message):
                self.assertEqual(understand(message, index=self.INDEX).issue, ('unknown_name', name))

    def test_a_number_inside_a_product_name_is_not_a_year(self):
        self.assertIsNone(understand('stock de Savon 2000', index=self.INDEX).issue)
        self.assertEqual(understand('ventes de savon 2000 en 2019', index=self.INDEX).issue, ('year', '2019'))

    def test_takings_of_the_day_are_revenue_not_cooking(self):
        for message in ('quelle est la recette du jour ?', 'recette du mois'):
            with self.subTest(message=message):
                found = understand(message, index=self.INDEX)
                self.assertEqual((found.intent, found.issue), ('SALES', None))


    def test_a_category_given_as_a_filter_does_not_compete_with_the_question(self):
        for message, intent in (('ruptures dans la catégorie Boissons', 'RUPTURE'),
                                ('valeur du stock de la catégorie Boissons', 'STOCK_VALUE'),
                                ('ventes de la catégorie Boissons ce mois', 'SALES'),
                                ('quelle est la catégorie de Savon 2000', 'CATEGORY'),
                                ('liste des catégories', 'CATEGORY')):
            with self.subTest(message=message):
                self.assertEqual(understand(message, index=self.INDEX).intent, intent)


class ReviewFilterTests(ChatFixture):
    def test_ruptures_of_a_category_stay_inside_it(self):
        other = Category.objects.create(name='Boissons test')
        Product.objects.create(name='Jus test', sku='T-JU', price=1, current_stock=9, stock_threshold=1, category=other)
        data = self.data('ruptures dans la catégorie Boissons test')
        self.assertEqual(data['context']['intent'], 'RUPTURE')
        self.assertEqual((data.get('rows', []), data['empty_reason']), ([], 'no_match'))


class UnappliedFilterTests(ChatFixture):
    """Une catégorie ou un fournisseur cité est toujours appliqué."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.drinks = Category.objects.create(name='Boissons')
        Product.objects.create(name='Jus test', sku='T-JU', price=1, current_stock=9, stock_threshold=1,
                               category=cls.drinks)

    def test_lists_stay_inside_the_category(self):
        for message in ('mouvements de stock Boissons', 'top des ventes Boissons', 'alertes Boissons',
                        'remboursements Boissons', 'quels produits risquent la rupture dans la catégorie Boissons'):
            with self.subTest(message=message):
                data = self.data(message)
                self.assertNotEqual(data['kind'], 'guidance')
                self.assertEqual(data.get('rows', []), [])

    def test_counting_the_products_of_a_category(self):
        data = self.data('combien de produits dans la catégorie Boissons ?')
        self.assertTrue(data['user_friendly_response'].startswith('1 produit'), data['user_friendly_response'])


class NamesInTheOtherLanguageTests(SimpleTestCase):
    INDEX = NameIndex.from_names({'products': ['Riz long vrac', 'Farine de blé sac', 'Café moulu sac']})

    def test_english_words_for_common_goods_reach_the_french_names(self):
        for message, product in (('how much rice do we have?', 'Riz long vrac'),
                                 ('will we run out of flour next week?', 'Farine de blé sac'),
                                 ('price of coffee', 'Café moulu sac')):
            with self.subTest(message=message):
                found = understand(message, index=self.INDEX)
                self.assertEqual((found.entities.get('product'), found.issue), (product, None))

    def test_the_catalogue_name_wins_over_the_translation(self):
        index = NameIndex.from_names({'products': ['Rice cooker', 'Riz long vrac']})
        self.assertEqual(understand('stock of rice cooker', index=index).entities['product'], 'Rice cooker')

    def test_a_good_that_is_not_sold_is_named_as_asked(self):
        self.assertEqual(understand('stock of sugar', index=self.INDEX).issue, ('unknown_name', 'sugar'))


class WordingVariantTests(SimpleTestCase):
    INDEX = NameIndex.from_names({'products': ['Café moulu sac'], 'suppliers': ['Grossiste test']})

    def test_priority_restocking_is_answered_with_the_recommendations(self):
        for message in ("qu'est-ce que je dois réapprovisionner en priorité ?", 'what should I restock first?'):
            with self.subTest(message=message):
                found = understand(message, index=self.INDEX)
                self.assertEqual((found.intent, found.competing), ('RECOMMANDATION', []))

    def test_a_misspelled_key_word_is_still_read(self):
        for message, intent in (('fournisseurr du café', 'SUPPLIER'), ('founisseur du café', 'SUPPLIER'),
                                ('mouvemnts du café', 'MOVEMENTS'), ('que dois-je commander ?', 'RECOMMANDATION')):
            with self.subTest(message=message):
                self.assertEqual(understand(message, index=self.INDEX).intent, intent)

    def test_sales_of_a_supplier_are_sales(self):
        self.assertEqual(understand('ventes du fournisseur Grossiste test ce mois', index=self.INDEX).intent, 'SALES')


class ScopedTotalsTests(ChatFixture):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.drinks = Category.objects.create(name='Boissons')
        juice = Product.objects.create(name='Jus test', sku='T-JU', price=100, current_stock=9, category=cls.drinks)
        sale = DonneeVente.objects.create(utilisateur=cls.user, status='Livré', montant_total=1190)
        ProduitDonneeVente.objects.create(donnee_vente=sale, produit=juice, quantite=2, prix_unitaire=100,
                                          remise_applique=10)
        ProduitDonneeVente.objects.create(donnee_vente=sale, produit=cls.rice1, quantite=1, prix_unitaire=1000)
        order = BonCommande.objects.create(utilisateur=cls.user, montant_total=900)
        ContenuDans.objects.create(bon_commande=order, produit=juice, quantite=5, prix_unitaire=80)
        ContenuDans.objects.create(bon_commande=order, produit=cls.rice1, quantite=1, prix_unitaire=500)

    def text(self, message):
        return self.data(message)['user_friendly_response']

    def test_sales_of_a_category_count_only_its_lines(self):
        text = self.text('ventes de la catégorie Boissons ce mois')
        self.assertIn('1 vente pour 190 Ar', text)
        self.assertIn('catégorie Boissons', text)
        self.assertIn('lignes', text)

    def test_comparison_of_a_category(self):
        text = self.text('compare les ventes de la catégorie Boissons')
        self.assertIn('190 Ar', text)
        self.assertIn('catégorie Boissons', text)

    def test_purchases_of_a_category_count_only_its_lines(self):
        text = self.text('achats de la catégorie Boissons')
        self.assertIn('1 bon de commande', text)
        self.assertIn('400 Ar', text)
        self.assertIn('catégorie Boissons', text)

    def test_sales_of_a_supplier(self):
        text = self.text('ventes du fournisseur Grossiste test ce mois')
        self.assertIn('fournisseur Grossiste test', text)
        self.assertNotIn('1 190', text.replace(NNBSP, ' '))


class WhyTests(ChatFixture):
    def after(self, previous, message='pourquoi ?'):
        return self.data(message, history=[{'role': 'user', 'content': previous}])

    def test_why_after_a_comparison_shows_what_moved(self):
        data = self.after('compare les ventes de ce mois et du mois dernier')
        self.assertEqual(data['column_keys'], ['product', 'previous_amount', 'amount', 'change'])
        self.assertEqual(data['rows'][0][0], 'Riz test 1 kg')
        self.assertIn('Je ne connais pas les causes', data['user_friendly_response'])

    def test_the_columns_of_an_explanation_are_named(self):
        data = self.after('compare les ventes de ce mois et du mois dernier')
        self.assertEqual(data['columns'], ['Produit', 'Période précédente (Ar)', 'Montant (Ar)', 'Écart (Ar)'])

    def test_why_within_a_category_says_so(self):
        data = self.after('compare les ventes de la catégorie Épicerie test')
        self.assertIn('catégorie Épicerie test', data['user_friendly_response'])

    def test_why_does_not_pick_one_of_several_products(self):
        data = self.after('stock de riz')
        self.assertEqual(data['kind'], 'guidance')

    def test_why_after_a_product_question_gives_the_figures_behind_it(self):
        data = self.after('vais-je manquer de Riz test 5 kg ?')
        text = data['user_friendly_response']
        self.assertEqual(data['kind'], 'facts')
        for part in ('Riz test 5 kg', 'en stock 2', 'seuil minimum 5', '30 derniers jours'):
            self.assertIn(part, text)

    def test_why_in_the_question_itself(self):
        data = self.data('pourquoi les ventes ont baissé ?')
        self.assertIn('Je ne connais pas les causes', data['user_friendly_response'])

    def test_why_with_nothing_to_explain(self):
        data = self.data('pourquoi ?')
        self.assertEqual(data['kind'], 'guidance')
        self.assertIn('après une comparaison', data['user_friendly_response'])


class SecondReviewTests(SimpleTestCase):
    INDEX = NameIndex.from_names({'products': ['Riz test 1 kg', 'Café moulu sac'], 'suppliers': ['Grossiste test']})
    HISTORY = [{'role': 'user', 'content': 'stock de Riz test 1 kg'}]

    def test_why_does_not_override_the_other_limits(self):
        for message, code in (('pourquoi le stock de licorne est bas ?', 'unknown_name'),
                              ('pourquoi les ventes ont baissé en 2019 ?', 'year'),
                              ('pourquoi mon bénéfice baisse ?', 'profit')):
            with self.subTest(message=message):
                self.assertEqual(understand(message, self.HISTORY, self.INDEX).issue[0], code)

    def test_why_with_its_own_subject_leaves_the_previous_product(self):
        found = understand('pourquoi les ventes ont baissé ?', self.HISTORY, self.INDEX)
        self.assertNotIn('product', found.entities)

    def test_a_supplier_does_not_turn_another_question_into_sales(self):
        for message, intent in (('top 5 des ventes du fournisseur Grossiste test', 'TOP_SALES'),
                                ('remboursements sur les ventes du fournisseur Grossiste test', 'REFUNDS')):
            with self.subTest(message=message):
                self.assertEqual(understand(message, index=self.INDEX).intent, intent)

    def test_a_real_word_is_not_corrected(self):
        self.assertNotEqual(understand('quelle provision de café ?', index=self.INDEX).intent, 'PREDICTION')


class SecondReviewAnswerTests(ChatFixture):
    def why(self, *previous, message='pourquoi ?'):
        return self.data(message, history=[{'role': 'user', 'content': item} for item in previous])

    def test_why_asks_which_product_when_several_match(self):
        data = self.data('pourquoi le riz test est en rupture ?')
        self.assertEqual(data['kind'], 'clarification')

    def test_why_does_not_jump_over_an_ambiguous_question(self):
        self.assertEqual(self.why('ventes ce mois', 'stock de riz ?')['kind'], 'guidance')

    def test_why_explains_the_period_that_was_asked(self):
        start, end = bounds('last_month', timezone.localdate())
        for previous in ('ventes du mois dernier', 'compare le mois dernier et ce mois'):
            with self.subTest(previous=previous):
                text = self.why(previous)['user_friendly_response']
                self.assertIn(day(start), text)

    def test_why_covers_a_rolling_period(self):
        self.assertEqual(self.why('ventes des 30 derniers jours')['kind'], 'facts')

    def test_the_direction_follows_the_compared_totals(self):
        # Une remise globale fait baisser le total alors que les lignes montent.
        DonneeVente.objects.filter(status='Livré', montant_total=3000).update(montant_total=100)
        text = self.why('compare les ventes de ce mois et du mois dernier')['user_friendly_response']
        self.assertIn('la baisse', text)
        self.assertIn('montants des lignes', text)

    def test_the_english_refusal_says_how_to_get_the_figures(self):
        self.assertIn('after a sales comparison', self.data('why?', language='en')['user_friendly_response'])
