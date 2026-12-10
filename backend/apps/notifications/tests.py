from django.test import TestCase
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.core.activity import record_activity

from . import views
from .models import Notification


def make_user(email, role='Utilisateur', **extra):
    return User.objects.create_user(
        username=email.split('@')[0], email=email, password='Vanille-Orage-2026!',
        first_name=extra.pop('first_name', 'Test'), last_name=extra.pop('last_name', 'User'), role=role, **extra,
    )


class ActivityJournalTests(TestCase):
    """`GET /api/notifications/activites/` : journal du tableau de bord administrateur."""

    def setUp(self):
        self.url = reverse('notifications_activites')
        self.admin = make_user('admin@predistock.test', role='Administrateur', first_name='Aina', last_name='Rabe')
        self.user = make_user('gestion@predistock.test', first_name='Rina', last_name='Rakoto')

    def client_for(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    def test_admin_sees_every_user_activity_newest_first(self):
        record_activity(self.user, 'Création', 'Supplier', 'Fournisseur A')
        record_activity(self.admin, 'Modification', 'Category', 'Épicerie')
        response = self.client_for(self.admin).get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        items = response.data['data']
        self.assertEqual([item['action'] for item in items], ['Modification — Category', 'Création — Supplier'])
        self.assertEqual(items[1]['details'], 'Fournisseur A a été Création.')
        self.assertEqual(items[1]['utilisateur'], 'Rina Rakoto')
        self.assertEqual(items[0]['utilisateur'], 'Aina Rabe')
        self.assertEqual(set(items[0]), {'id', 'action', 'details', 'date', 'utilisateur'})

    def test_title_suffix_is_removed_and_missing_user_is_null(self):
        Notification.creer(utilisateur=None, data={'objet_nom': 'Riz', 'model_name': 'Product', 'notif': 'inséré(e)'},
                           titre='Entrée de produit')
        item = self.client_for(self.admin).get(self.url).data['data'][0]
        self.assertEqual(item['action'], 'Entrée de produit')
        self.assertIsNone(item['utilisateur'])

    def test_non_admin_and_anonymous_are_refused(self):
        self.assertEqual(self.client_for(self.user).get(self.url).status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(APIClient().get(self.url).status_code, status.HTTP_401_UNAUTHORIZED)

    def test_journal_is_capped(self):
        Notification.objects.bulk_create(
            Notification(utilisateur=self.user, titre=f'Action {index}', message='m') for index in range(5)
        )
        original = views.ACTIVITY_LIMIT
        views.ACTIVITY_LIMIT = 3
        try:
            response = self.client_for(self.admin).get(self.url)
        finally:
            views.ACTIVITY_LIMIT = original
        self.assertEqual(len(response.data['data']), 3)
