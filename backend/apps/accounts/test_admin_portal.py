"""Portail administrateur caché : création verrouillée par clé, connexion réservée aux admins."""
from django.conf import settings
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from apps.core.permissions import is_administrator

from .models import User

SETUP_KEY = 'cle-de-test-tres-longue-0123456789'
STRONG_PASSWORD = 'Vanille-Orage-2026!'
COOKIE = getattr(settings, 'AUTH_COOKIE_NAME', 'auth_token')


def registration_payload(**overrides):
    payload = {
        'setup_key': SETUP_KEY,
        'first_name': 'Aina',
        'last_name': 'Rabe',
        'email': 'Premier.Admin@PrediStock.test',
        'password': STRONG_PASSWORD,
        'password_confirm': STRONG_PASSWORD,
    }
    payload.update(overrides)
    return payload


def make_user(email, password=STRONG_PASSWORD, role='Utilisateur', **extra):
    return User.objects.create_user(
        username=email.split('@')[0][:30], email=email, password=password,
        first_name='Test', last_name='User', role=role, **extra,
    )


@override_settings(ADMIN_PORTAL_ENABLED=True, ADMIN_SETUP_KEY=SETUP_KEY)
class AdminPortalTestCase(TestCase):
    def setUp(self):
        cache.clear()  # quotas de tentatives remis à zéro
        self.client = APIClient()
        self.register_url = reverse('admin_portal_register')
        self.login_url = reverse('admin_portal_login')

    def register(self, **overrides):
        return self.client.post(self.register_url, registration_payload(**overrides), format='json')

    def login(self, email, password=STRONG_PASSWORD, client=None):
        return (client or self.client).post(self.login_url, {'email': email, 'password': password}, format='json')


class AdminPortalAvailabilityTests(AdminPortalTestCase):
    @override_settings(ADMIN_PORTAL_ENABLED=False)
    def test_disabled_portal_returns_404_on_every_route(self):
        self.assertEqual(self.client.get(self.login_url).status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(self.login('x@predistock.test').status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(self.register().status_code, status.HTTP_404_NOT_FOUND)
        self.assertFalse(User.objects.exists())

    @override_settings(ADMIN_PORTAL_ENABLED=False)
    def test_disabled_portal_never_answers_429(self):
        for _ in range(8):
            response = self.register()
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_enabled_portal_reports_status(self):
        response = self.client.get(self.login_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data['data']['enabled'])

    @override_settings(ADMIN_SETUP_KEY='')
    def test_registration_disabled_without_configured_key(self):
        response = self.register(setup_key='')
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.assertFalse(User.objects.exists())

    def test_csrf_is_required(self):
        client = APIClient(enforce_csrf_checks=True)
        self.assertEqual(client.post(self.register_url, registration_payload(), format='json').status_code,
                         status.HTTP_403_FORBIDDEN)
        self.assertEqual(self.login('x@predistock.test', client=client).status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(User.objects.exists())


class AdminPortalRegisterTests(AdminPortalTestCase):
    def test_valid_key_creates_administrator_without_session(self):
        with self.assertLogs('predistock.security', level='WARNING') as logs:
            response = self.register()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        user = User.objects.get()
        self.assertEqual(user.email, 'premier.admin@predistock.test')
        self.assertEqual(user.role, 'Administrateur')
        self.assertTrue(user.is_active)
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)
        self.assertTrue(is_administrator(user))
        self.assertNotIn(COOKIE, response.cookies)
        self.assertFalse(Token.objects.filter(user=user).exists())
        self.assertNotIn(STRONG_PASSWORD, str(response.data))
        output = '\n'.join(logs.output)
        self.assertIn('administrateur créé', output)
        self.assertNotIn(STRONG_PASSWORD, output)
        self.assertNotIn(SETUP_KEY, output)

    def test_missing_or_wrong_key_is_refused_and_logged(self):
        for key in ('', 'mauvaise-cle'):
            with self.subTest(key=key), self.assertLogs('predistock.security', level='WARNING') as logs:
                response = self.register(setup_key=key)
                self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
                self.assertIn('setup_key', response.data['data'])
                output = '\n'.join(logs.output)
                self.assertIn("clé d'installation invalide", output)
                self.assertIn('premier.admin@predistock.test', output)
                self.assertNotIn(SETUP_KEY, output)
                self.assertNotIn(STRONG_PASSWORD, output)
                if key:
                    self.assertNotIn(key, output)
        self.assertFalse(User.objects.exists())

    def test_wrong_key_does_not_reveal_existing_email(self):
        make_user('premier.admin@predistock.test')
        with self.assertLogs('predistock.security', level='WARNING'):
            response = self.register(setup_key='mauvaise-cle')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertNotIn('email', response.data['data'])

    def test_duplicate_email_and_weak_password_return_field_errors(self):
        make_user('premier.admin@predistock.test')
        response = self.register(email='PREMIER.ADMIN@predistock.test')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('email', response.data['data'])

        response = self.register(email='autre@predistock.test', password_confirm='Autre-Mot-2026!')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('password_confirm', response.data['data'])

        response = self.register(email='autre@predistock.test', password='abcdefghijk', password_confirm='abcdefghijk')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('12 caractères', ' '.join(response.data['data']['password']))
        self.assertEqual(User.objects.count(), 1)

    def test_creation_is_locked_once_an_active_administrator_exists(self):
        make_user('deja.admin@predistock.test', role='Administrateur')
        with self.assertLogs('predistock.security', level='WARNING'):
            response = self.register()
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)
        self.assertFalse(User.objects.filter(email='premier.admin@predistock.test').exists())

    def test_superuser_also_locks_creation(self):
        User.objects.create_superuser(username='root', email='root@predistock.test', password=STRONG_PASSWORD)
        with self.assertLogs('predistock.security', level='WARNING'):
            self.assertEqual(self.register().status_code, status.HTTP_409_CONFLICT)

    def test_creation_reopens_when_every_administrator_is_inactive(self):
        make_user('ancien.admin@predistock.test', role='Administrateur', status='inactive')
        with self.assertLogs('predistock.security', level='WARNING'):
            response = self.register()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)

    def test_wrong_keys_count_in_quota(self):
        with self.assertLogs('predistock.security', level='WARNING'):
            for _ in range(5):
                self.assertEqual(self.register(setup_key='mauvaise-cle').status_code, status.HTTP_403_FORBIDDEN)
        response = self.register()
        self.assertEqual(response.status_code, status.HTTP_429_TOO_MANY_REQUESTS)
        self.assertFalse(User.objects.exists())


class AdminPortalLoginTests(AdminPortalTestCase):
    def test_administrator_login_sets_cookie(self):
        admin = make_user('admin@predistock.test', role='Administrateur')
        response = self.login('ADMIN@predistock.test')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertIn(COOKIE, response.cookies)
        self.assertTrue(response.cookies[COOKIE]['httponly'])
        self.assertEqual(response.data['data']['user']['email'], 'admin@predistock.test')
        admin.refresh_from_db()
        self.assertIsNotNone(admin.last_login)

    def test_first_admin_can_register_then_login(self):
        with self.assertLogs('predistock.security', level='WARNING'):
            self.assertEqual(self.register().status_code, status.HTTP_201_CREATED)
        self.assertEqual(self.login('premier.admin@predistock.test').status_code, status.HTTP_200_OK)

    def test_non_admin_gets_generic_error_without_cookie(self):
        user = make_user('user@predistock.test')
        good_password = self.login('user@predistock.test')
        unknown_email = self.login('inconnu@predistock.test')
        wrong_password = self.login('user@predistock.test', password='mauvais-mot-de-passe')
        for response in (good_password, unknown_email, wrong_password):
            self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
            self.assertNotIn(COOKIE, response.cookies)
        # Réponses identiques : impossible de distinguer compte inconnu, mauvais mot de passe et non-admin.
        self.assertEqual(good_password.data, unknown_email.data)
        self.assertEqual(good_password.data, wrong_password.data)
        user.refresh_from_db()
        self.assertIsNone(user.last_login)
        self.assertFalse(Token.objects.filter(user=user).exists())

    def test_inactive_administrator_cannot_login(self):
        make_user('inactif@predistock.test', role='Administrateur', status='inactive')
        response = self.login('inactif@predistock.test')
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertNotIn(COOKIE, response.cookies)

    def test_login_attempts_are_throttled(self):
        rate = int(settings.REST_FRAMEWORK['DEFAULT_THROTTLE_RATES']['login_account'].split('/')[0])
        for _ in range(rate):
            self.login('cible@predistock.test', password='mauvais')
        self.assertEqual(self.login('cible@predistock.test').status_code, status.HTTP_429_TOO_MANY_REQUESTS)


class PublicRegisterCannotCreateAdministratorTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_anonymous_register_with_admin_role_creates_no_administrator(self):
        response = APIClient().post(reverse('api_register'), {
            'email': 'pirate@predistock.test', 'first_name': 'Pi', 'last_name': 'Rate',
            'role': 'Administrateur', 'password': STRONG_PASSWORD,
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(User.objects.filter(role='Administrateur').exists())
        self.assertFalse(any(is_administrator(user) for user in User.objects.filter(is_active=True)))
