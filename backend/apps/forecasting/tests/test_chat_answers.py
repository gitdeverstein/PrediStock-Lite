"""Réponses du chat sur des données fictives : chiffres exacts, résultat vide ou données absentes, base indisponible,
précisions, aide et anglais."""
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.db import DatabaseError
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.catalogue.models import Category, Product, Supplier
from apps.commandes.models import (
    BonCommande,
    DonneeVente,
    ProduitDonneeVente,
    Remboursement,
)
from apps.forecasting.assistant import NameIndex, queries, responses, understand
from apps.forecasting.assistant.periods import bounds
from apps.forecasting.models import Prediction
from apps.notifications.models import Alerte
from apps.stock.services import cancel_movement, record_movement

NNBSP = ' '


class ChatFixture(TestCase):
    @classmethod
    def setUpTestData(cls):
        today = timezone.localdate()
        cls.user = User.objects.create_user(username='chat-a', email='chat-a@exemple.invalid')
        cls.other = User.objects.create_user(username='chat-b', email='chat-b@exemple.invalid')
        grocery = Category.objects.create(name='Épicerie test')
        cls.supplier = Supplier.objects.create(name='Grossiste test', email='g@exemple.invalid', lead_time=5)
        new = {'category': grocery, 'supplier': cls.supplier, 'stock_threshold': 5}
        cls.rice1 = Product.objects.create(name='Riz test 1 kg', sku='T-R1', price=1000, **new)
        cls.rice5 = Product.objects.create(name='Riz test 5 kg', sku='T-R5', price=4000, **new)
        cls.soap = Product.objects.create(name='Savon test', sku='T-SA', price=None, **new)
        cls.oil = Product.objects.create(name='Huile test', sku='T-HU', price=0, **new)
        # Mouvements : un vivant, un annulé (l'original et son annulation sont ignorés).
        record_movement(produit=cls.rice1, movement_type='IN', quantity=5, reason='Réception')
        cancel_movement(record_movement(produit=cls.rice1, movement_type='IN', quantity=3, reason='Erreur'))
        # Ventes : ce mois-ci 1 livrée (3 000) + 1 en attente (500) ; le mois dernier 1 livrée (2 000).
        sale = DonneeVente.objects.create(utilisateur=cls.user, status='Livré', montant_total=3000)
        ProduitDonneeVente.objects.create(donnee_vente=sale, produit=cls.rice1, quantite=3, prix_unitaire=1000)
        DonneeVente.objects.create(utilisateur=cls.user, status='En attente', montant_total=500)
        old = DonneeVente.objects.create(utilisateur=cls.user, status='Livré', montant_total=2000)
        ProduitDonneeVente.objects.create(donnee_vente=old, produit=cls.rice1, quantite=2, prix_unitaire=1000)
        last_month_start = bounds('last_month', today)[0]
        DonneeVente.objects.filter(pk=old.pk).update(
            date_vente=timezone.make_aware(timezone.datetime.combine(last_month_start, timezone.datetime.min.time())))
        # Achats : une livraison en 4 jours (7 000) et une commande en attente (1 000).
        now = timezone.now()
        BonCommande.objects.create(utilisateur=cls.user, fournisseur=cls.supplier, status='Livré', montant_total=7000,
                                   date_commande=now - timedelta(days=4), livraison_actuelle=now)
        BonCommande.objects.create(utilisateur=cls.user, fournisseur=cls.supplier, montant_total=1000)
        Remboursement.objects.create(source_type='Vente', source_id=sale.pk, produit=cls.rice1, quantite=1, montant=300)
        Remboursement.objects.create(source_type='Vente', source_id=sale.pk, produit=cls.rice1, quantite=1, montant=200,
                                     statut_reglement='Réglé')
        Alerte.objects.create(produit=cls.rice5, type_alert='Seuil', priorite='haute', message='bas')
        Alerte.objects.create(produit=cls.oil, type_alert='Rupture', priorite='critique', message='vide')
        Alerte.objects.create(produit=cls.rice1, type_alert='Seuil', priorite='critique', message='réglé', est_resolu=True)
        # Stocks fixés après coup : les ventes livrées créent elles-mêmes des sorties de stock.
        Product.objects.filter(pk=cls.rice1.pk).update(current_stock=10)
        Product.objects.filter(pk=cls.rice5.pk).update(current_stock=2)
        Product.objects.filter(pk=cls.soap.pk).update(current_stock=7)
        Product.objects.filter(pk=cls.oil.pk).update(current_stock=0)
        # Prévisions : riz 1 kg sans rupture, riz 5 kg en rupture dans 3 jours, savon sans prévision.
        for offset in range(1, 6):
            Prediction.objects.create(product=cls.rice1, date_prediction=today + timedelta(days=offset), stock_prevu=8,
                                      horizon=offset, modele_utilise='test')
            Prediction.objects.create(product=cls.rice5, date_prediction=today + timedelta(days=offset),
                                      stock_prevu=2 - offset, rupture=offset >= 3, horizon=offset, modele_utilise='test')

    def setUp(self):
        cache.clear()   # le compteur de limitation du chat ne passe pas d'un test à l'autre

    def ask(self, message, user=None, **extra):
        client = APIClient()
        client.force_authenticate(user or self.user)
        response = client.post('/api/forecasting/chat/', {'message': message, **extra}, format='json')
        return response

    def data(self, message, **extra):
        response = self.ask(message, **extra)
        self.assertEqual(response.status_code, 200, response.data)
        return response.data['data']


class ExactFiguresTests(ChatFixture):
    def test_stock_value_counts_priced_products_only(self):
        data = self.data('valeur du stock')
        self.assertEqual(data['rows'], [('Épicerie test', 4, Decimal(18000))])
        self.assertIn(f'Valeur du stock : 18{NNBSP}000 Ar', data['user_friendly_response'])
        self.assertIn('2 produits sans prix ne sont pas comptés', data['user_friendly_response'])

    def test_sales_of_the_month_by_status(self):
        data = self.data("chiffre d'affaires du mois")
        self.assertEqual(sorted(data['rows']), [('En attente', 1, Decimal(500)), ('Livré', 1, Decimal(3000))])
        self.assertIn(f'1 vente pour 3{NNBSP}000 Ar', data['user_friendly_response'])

    def test_comparison_with_last_month(self):
        data = self.data('compare les ventes de ce mois et du mois dernier')
        self.assertEqual(data['rows'], [('ce mois-ci', 1, Decimal(3000)), ('le mois dernier', 1, Decimal(2000))])
        self.assertIn('en hausse', data['user_friendly_response'])
        self.assertIn('+50,0\u00a0%', data['user_friendly_response'])

    def test_pending_purchase_orders(self):
        self.assertEqual(self.data('commandes fournisseurs en attente')['rows'], [('En attente', 1, Decimal(1000))])
        self.assertEqual(sorted(self.data('bons de commande')['rows']),
                         [('En attente', 1, Decimal(1000)), ('Livré', 1, Decimal(7000))])

    def test_refunds_and_unsettled_total(self):
        self.assertEqual([row[4] for row in self.data('remboursements non réglés')['rows']], [Decimal(300)])
        text = self.data('liste des retours')['user_friendly_response']
        self.assertIn('2 remboursements pour 500 Ar, dont 300 Ar non réglés', text)

    def test_active_alerts_most_urgent_first(self):
        rows = self.data('alertes actives')['rows']
        self.assertEqual([(row[1], row[3]) for row in rows], [('Huile test', 'Critique'), ('Riz test 5 kg', 'Haute')])

    def test_cancelled_movements_are_ignored(self):
        rows = self.data('derniers mouvements de riz test 1 kg')['rows']
        self.assertEqual(sorted((row[2], row[3], row[4]) for row in rows if row[2] == 'Entrée'),
                         [('Entrée', Decimal(5), 'Réception')])
        self.assertNotIn('Erreur', [row[4] for row in rows])
        self.assertEqual(self.data('entrées de riz test 1 kg')['rows'][0][3], Decimal(5))

    def test_dormant_products(self):
        names = {row[0] for row in self.data('produits sans mouvement depuis 30 jours')['rows']}
        self.assertEqual(names, {'Riz test 5 kg', 'Savon test', 'Huile test'})

    def test_supplier_measured_delay_and_volume(self):
        row = self.data('délais des fournisseurs')['rows'][0]
        self.assertEqual(row, ('Grossiste test', 5, 2, Decimal(8000), 4.0))

    def test_shortage_verdicts(self):
        cases = {'Riz test 1 kg': ('enough', 'Non :'), 'Riz test 5 kg': ('rupture_expected', 'Oui :'),
                 'Savon test': ('no_forecast', 'Je ne peux pas le dire'), 'Huile test': ('out_now', 'déjà en rupture')}
        for name, (verdict, words) in cases.items():
            with self.subTest(product=name):
                data = self.data(f'vais-je manquer de {name} ?')
                self.assertEqual(data['rows'][0][4], responses.VALUES['fr'][verdict])
                self.assertIn(words, data['user_friendly_response'])

    def test_answer_links_to_the_product_page(self):
        self.assertEqual(self.data('stock riz test 5 kg')['link'], f'/product/{self.rice5.pk}')


class EmptyAndUnavailableTests(ChatFixture):
    def test_no_match_differs_from_no_data(self):
        data = self.data('prévision pour savon test')
        self.assertEqual((data['rows'], data['empty_reason']), ([], 'no_match'))
        Prediction.objects.all().delete()
        data = self.data('prévision pour savon test')
        self.assertEqual(data['empty_reason'], 'no_data')
        self.assertIn("Aucune prévision n'a encore été calculée", data['user_friendly_response'])

    @override_settings(DOCUMENT_READ_POLICY='owner')
    def test_documents_of_others_count_as_no_data_in_owner_mode(self):
        response = self.ask("chiffre d'affaires du mois", user=self.other)
        data = response.data['data']
        self.assertEqual((data['rows'], data['empty_reason']), ([], 'no_data'))
        self.assertIn('(ou visible pour votre compte)', data['user_friendly_response'])

    def test_database_error_is_reported_as_unavailable(self):
        failing = patch.dict(queries.QUERIES, {'STOCK_VALUE': lambda *args: (_ for _ in ()).throw(DatabaseError('down'))})
        with failing:
            response = self.ask('valeur du stock')
        self.assertEqual(response.status_code, 503)
        self.assertEqual((response.data['success'], response.data['reason']), (False, 'unavailable'))


class DialogueTests(ChatFixture):
    def test_ambiguous_product_asks_which_one_then_answers(self):
        data = self.data('stock riz test')
        self.assertEqual(data['kind'], 'clarification')
        self.assertEqual([choice['label'] for choice in data['choices']], ['Riz test 1 kg', 'Riz test 5 kg'])
        answer = self.data(data['choices'][1]['message'])
        self.assertEqual((answer['kind'], answer['context']['product_id']), ('facts', self.rice5.pk))

    def test_unknown_question_gets_close_formulations_not_an_error(self):
        data = self.data('blabla xyz')
        self.assertEqual((data['kind'], data['understood'], len(data['suggestions'])), ('guidance', False, 3))

    def test_facts_come_with_follow_up_suggestions(self):
        suggestions = self.data('stock riz test 5 kg')['suggestions']
        self.assertEqual(len(suggestions), 3)
        self.assertIn('Prévision pour Riz test 5 kg', [s['message'] for s in suggestions])

    def test_english_question_gets_an_english_answer(self):
        data = self.data('stock value')
        self.assertEqual((data['language'], data['columns'][0]), ('en', 'Category'))
        self.assertIn('Stock value: 18,000 Ar', data['user_friendly_response'])

    def test_interface_language_is_used_when_the_message_is_neutral(self):
        data = self.data('riz test 1 kg', language='en')
        self.assertEqual((data['language'], data['columns'][1]), ('en', 'Current stock'))


class ExamplesAreUnderstoodTests(SimpleTestCase):
    """Chaque suggestion proposée par le chat est elle-même comprise comme prévu."""
    INDEX = NameIndex.from_rows(products=[(1, 'Riz test 1 kg')])

    def test_every_example_leads_to_its_intent(self):
        for intent, (generic, specific) in responses.EXAMPLES.items():
            for language in ('fr', 'en'):
                for product in (None, 'Riz test 1 kg') if specific else (None,):
                    message = responses.example(intent, language, product)
                    with self.subTest(message=message):
                        understood = understand(message, index=self.INDEX, language=language)
                        self.assertEqual((understood.intent, understood.language, understood.competing),
                                         (intent, language, []))
                        if product:
                            self.assertEqual(understood.ids, {'product': 1})
