"""Index des noms du chat : présélection sans perte, cache invalidé, temps par étape en mode DEBUG."""
import random
from unittest.mock import patch

from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.catalogue.models import Product
from apps.forecasting.assistant import NameIndex, names, understand
from apps.forecasting.assistant.entities import match_names
from apps.forecasting.assistant.normalize import basic

WORDS = ['riz', 'sucre', 'huile', 'farine', 'savon', 'lait', 'eau', 'biscuit', 'pates', 'sel', 'the', 'cafe',
         'makalioka', 'roux', 'palme', 'poudre', 'marseille', 'vanille', 'chocolat', 'tomate', 'sardine', 'mangue']
UNITS = ['1 kg', '5 kg', '25 kg', '50 kg', '1 L', '2 L', '1,5 L', '400 g', '500 g', '']


def synthetic_names(count, seed=7):
    generator = random.Random(seed)
    found = set()
    while len(found) < count:
        words = generator.sample(WORDS, generator.choice((1, 2, 3)))
        found.add(f"{' '.join(words).capitalize()} {generator.choice(UNITS)} n{generator.randrange(10_000)}".strip())
    return sorted(found)


MESSAGES = [
    'stock riz makalioka', 'stock riz makaliokaa', 'prevision sucre roux', 'qtt savon marseille 1 kg',
    'huile de palme 2 L', 'stock farine de ble', 'chocolat vanile', 'liste des produits', 'tomatte sardine',
    'combien de lait en poudre 400 g', 'mangue', 'eau 1,5 L',
]


def signature(matches):
    return [(m.entry.kind, m.entry.pk, round(m.score, 6), m.full) for m in matches]


class PreselectionTests(SimpleTestCase):
    INDEX = NameIndex.from_rows(products=list(enumerate(synthetic_names(3000), 1)))

    def test_preselection_never_changes_the_result(self):
        for message in MESSAGES:
            base = basic(message)
            with self.subTest(message=message):
                self.assertEqual(signature(match_names(base, *self.INDEX.candidates(base))),
                                 signature(match_names(base, self.INDEX.entries)))

    def test_typo_distance_is_computed_on_few_words(self):
        from apps.forecasting.assistant import entities
        with patch.object(entities, 'levenshtein', wraps=entities.levenshtein) as distance:
            understood = understand('stock riz makaliokaa 50 kg', index=self.INDEX)
        self.assertLessEqual(distance.call_count, 20)
        self.assertEqual(understood.intent, 'STOCK')
        self.assertEqual(self.INDEX.candidates(basic('quelle est la question'))[0], [])


class NameCacheTests(TestCase):
    def setUp(self):
        names.invalidate()
        self.rice = Product.objects.create(name='Riz cache', sku='C-RIZ')

    def test_index_is_reused_until_a_name_changes(self):
        first = names.name_index()
        with self.assertNumQueries(0):  # empreinte relue au plus toutes les FRESHNESS_SECONDS secondes
            self.assertIs(names.name_index(), first)
        with patch.object(names, 'FRESHNESS_SECONDS', 0), self.assertNumQueries(3):  # l'empreinte, pas les noms
            self.assertIs(names.name_index(), first)
        Product.objects.create(name='Sucre cache', sku='C-SUC')
        self.assertIsNot(names.name_index(), first)
        self.assertEqual(names.name_index().name_of('product', Product.objects.get(name='Sucre cache').pk), 'Sucre cache')

    def test_rename_and_delete_are_seen(self):
        names.name_index()
        self.rice.name = 'Riz renommé'
        self.rice.save()
        self.assertEqual(names.name_index().name_of('product', self.rice.pk), 'Riz renommé')
        pk = self.rice.pk
        self.rice.delete()
        self.assertIsNone(names.name_index().name_of('product', pk))

    def test_change_from_another_process_is_seen_after_the_freshness_delay(self):
        names.name_index()
        Product.objects.filter(pk=self.rice.pk).update(is_active=False)  # aucun signal, comme un autre processus
        self.assertEqual(names.name_index().name_of('product', self.rice.pk), 'Riz cache')
        with patch.object(names, 'FRESHNESS_SECONDS', 0):
            self.assertIsNone(names.name_index().name_of('product', self.rice.pk))

    def test_stock_changes_do_not_rebuild_the_index(self):
        first = names.name_index()
        Product.objects.filter(pk=self.rice.pk).update(current_stock=42)  # comme apply_movement
        with patch.object(names, 'FRESHNESS_SECONDS', 0):
            self.assertIs(names.name_index(), first)


class TimingTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(User.objects.create_user(username='chat-timing'))

    def ask(self):
        return self.client.post('/api/forecasting/chat/', {'message': 'combien de produits'}, format='json').data['data']

    @override_settings(DEBUG=True)
    def test_step_timings_in_debug(self):
        self.assertEqual(set(self.ask()['timings_ms']), {'index', 'understand', 'answer', 'total'})

    @override_settings(DEBUG=False)
    def test_no_timings_in_production(self):
        self.assertNotIn('timings_ms', self.ask())


class PartialNameTests(SimpleTestCase):
    """Un nom long est retrouvé par un mot qui le distingue ; le reste du temps, il faut le citer assez complètement."""

    def understood(self, message, products):
        return understand(message, index=NameIndex.from_names({'products': products}))

    def test_one_distinctive_word_finds_a_long_name(self):
        products = ['Riz Makalioka premium sac de cinquante kilogrammes', 'Sucre roux 1 kg', 'Huile de palme 1 L']
        for message in ('stock du riz', 'stock riz makalioka', 'riz'):
            with self.subTest(message=message):
                self.assertEqual(self.understood(message, products).entities.get('product'), products[0])

    def test_two_products_sharing_the_word_ask_which_one(self):
        products = ['Riz Makalioka premium sac de cinquante kilogrammes', 'Riz parfumé de luxe en sachet individuel',
                    'Sucre roux 1 kg']
        found = self.understood('stock du riz', products)
        self.assertEqual(sorted(found.ambiguous.get('product', [])), sorted(products[:2]))

    def test_common_or_frequent_words_do_not_designate_a_product(self):
        crowded = [f'Boisson gazeuse parfum {n} en bouteille de verre' for n in ('citron', 'orange', 'fraise', 'menthe')]
        self.assertNotIn('product', self.understood('stock boisson', crowded).entities)   # mot dans plus de 3 noms
        self.assertNotIn('product', self.understood('liste des produits', ['Produit exemple avec un nom très long']).entities)
        self.assertNotIn('product', self.understood('stock sur les étagères', ['Les gaufrettes au chocolat noir 200 g']).entities)

