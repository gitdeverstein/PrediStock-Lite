from django.test import TestCase, override_settings
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from apps.accounts.models import User


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class AdminUserManagementTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(username='admin', email='admin@example.invalid', role='Administrateur')
        self.second_admin = User.objects.create_user(username='admin2', email='admin2@example.invalid', role='Administrateur')
        self.member = User.objects.create_user(username='member', email='member@example.invalid', role='Utilisateur')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def url(self, user):
        return f'/api/accounts/users/{user.pk}/'

    def test_admin_can_edit_account_fields_and_role(self):
        response = self.client.patch(self.url(self.member), {
            'first_name': 'Awa', 'department': 'Achats', 'role': 'Gestionnaire de Stock',
        }, format='json')
        self.assertEqual(response.status_code, 200)
        self.member.refresh_from_db()
        self.assertEqual((self.member.first_name, self.member.department, self.member.role),
                         ('Awa', 'Achats', 'Gestionnaire de Stock'))

    def test_deactivation_blocks_account_and_revokes_tokens(self):
        Token.objects.create(user=self.member)
        response = self.client.patch(self.url(self.member), {'status': 'inactive'}, format='json')
        self.assertEqual(response.status_code, 200)
        self.member.refresh_from_db()
        self.assertFalse(self.member.is_active)
        self.assertFalse(Token.objects.filter(user=self.member).exists())

    def test_reactivation_restores_account(self):
        self.client.patch(self.url(self.member), {'status': 'inactive'}, format='json')
        self.client.patch(self.url(self.member), {'status': 'active'}, format='json')
        self.member.refresh_from_db()
        self.assertTrue(self.member.is_active)

    def test_invalid_role_or_status_is_rejected(self):
        self.assertEqual(self.client.patch(self.url(self.member), {'role': 'Root'}, format='json').status_code, 400)
        self.assertEqual(self.client.patch(self.url(self.member), {'status': 'banni'}, format='json').status_code, 400)

    def test_admin_cannot_deactivate_demote_or_delete_own_account(self):
        for payload in ({'status': 'inactive'}, {'role': 'Utilisateur'}):
            self.assertEqual(self.client.patch(self.url(self.admin), payload, format='json').status_code, 400)
        self.assertEqual(self.client.delete(self.url(self.admin)).status_code, 403)
        self.admin.refresh_from_db()
        self.assertTrue(self.admin.is_active)
        self.assertEqual(self.admin.role, 'Administrateur')

    def test_ordinary_user_cannot_edit_accounts(self):
        self.client.force_authenticate(self.member)
        response = self.client.patch(self.url(self.second_admin), {'role': 'Utilisateur'}, format='json')
        self.assertEqual(response.status_code, 403)
