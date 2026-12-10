"""Portail administrateur caché (frontend `/4dm1n`).

Deux points d'entrée :
- création du premier administrateur, protégée par la clé `ADMIN_SETUP_KEY` et
  verrouillée dès qu'un administrateur actif existe (les suivants se créent
  depuis l'écran Comptes) ;
- connexion réservée aux administrateurs.

Cacher l'URL n'est pas une protection : tout le portail répond 404 si
`ADMIN_PORTAL_ENABLED` est faux, la création répond 404 si aucune clé n'est
configurée, et les réponses de connexion ne révèlent pas l'existence d'un compte.
"""
import hmac
import logging
import uuid

from django.conf import settings
from django.contrib.auth import authenticate
from django.contrib.auth.hashers import make_password
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Q
from django.http import Http404
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny
from rest_framework.views import APIView

from apps.core.permissions import is_administrator
from apps.core.throttling import AdminSetupThrottle, LoginAccountThrottle, LoginAddressThrottle
from apps.core.utils import StandardResponse

from .models import User
from .views import open_session_response

logger = logging.getLogger('predistock.security')

ADMIN_ROLE = 'Administrateur'
ADMIN_PASSWORD_MIN_LENGTH = 12
GENERIC_LOGIN_ERROR = 'Email ou mot de passe incorrect.'
INVALID_KEY_ERROR = "Clé d'installation invalide."


def portal_enabled():
    return bool(getattr(settings, 'ADMIN_PORTAL_ENABLED', False))


def setup_key():
    return str(getattr(settings, 'ADMIN_SETUP_KEY', '') or '').strip()


def normalize_email(value):
    return str(value or '').strip().lower()[:254]


def active_administrator_exists():
    return User.objects.filter(is_active=True).filter(Q(is_superuser=True) | Q(role=ADMIN_ROLE)).exists()


def client_address(request):
    return AdminSetupThrottle().get_ident(request)


class AdminPortalRegisterSerializer(serializers.Serializer):
    first_name = serializers.CharField(max_length=150, trim_whitespace=True)
    last_name = serializers.CharField(max_length=150, trim_whitespace=True)
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    password_confirm = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate_email(self, value):
        email = normalize_email(value)
        if User.objects.filter(email__iexact=email).exists():
            raise serializers.ValidationError('Cette adresse e-mail est déjà utilisée.')
        return email

    def validate(self, attrs):
        password = attrs['password']
        if password != attrs['password_confirm']:
            raise serializers.ValidationError({'password_confirm': 'Les mots de passe ne correspondent pas.'})
        errors = []
        if len(password) < ADMIN_PASSWORD_MIN_LENGTH:
            errors.append(f'Le mot de passe doit contenir au moins {ADMIN_PASSWORD_MIN_LENGTH} caractères.')
        candidate = User(email=attrs['email'], first_name=attrs['first_name'], last_name=attrs['last_name'])
        try:
            validate_password(password, user=candidate)
        except DjangoValidationError as exc:
            errors.extend(message for message in exc.messages if message not in errors)
        if errors:
            raise serializers.ValidationError({'password': errors})
        return attrs


class AdminPortalView(APIView):
    """Base commune : pas d'authentification (un cookie périmé ne doit pas bloquer), 404 si le portail est coupé."""
    authentication_classes = []
    permission_classes = [AllowAny]

    def initial(self, request, *args, **kwargs):
        # Avant les quotas : un portail coupé ne doit jamais répondre 429 (ce qui trahirait son existence).
        if not portal_enabled():
            raise Http404
        super().initial(request, *args, **kwargs)


@method_decorator(csrf_protect, name='dispatch')
class AdminPortalRegisterView(AdminPortalView):
    throttle_classes = [AdminSetupThrottle]

    def initial(self, request, *args, **kwargs):
        if portal_enabled() and not setup_key():
            raise Http404
        super().initial(request, *args, **kwargs)

    def post(self, request):
        email = normalize_email(request.data.get('email'))
        submitted_key = str(request.data.get('setup_key') or '')
        # La clé est vérifiée avant les champs : sans elle, on ne peut pas sonder les e-mails existants.
        if not hmac.compare_digest(submitted_key.encode('utf-8'), setup_key().encode('utf-8')):
            logger.warning("Portail admin : clé d'installation invalide (ip=%s, email=%s).",
                           client_address(request), email or '-')
            return StandardResponse.render(
                data={'setup_key': [INVALID_KEY_ERROR]},
                message=INVALID_KEY_ERROR,
                status_code=status.HTTP_403_FORBIDDEN,
            )

        serializer = AdminPortalRegisterSerializer(data=request.data)
        if not serializer.is_valid():
            return StandardResponse.render(
                data=serializer.errors, message='Données invalides.', status_code=status.HTTP_400_BAD_REQUEST,
            )

        data = serializer.validated_data
        with transaction.atomic():
            # Verrou : le portail ne sert qu'à créer le premier administrateur.
            if active_administrator_exists():
                logger.warning('Portail admin : création refusée, un administrateur existe déjà (ip=%s, email=%s).',
                               client_address(request), email)
                return StandardResponse.render(
                    message='La création est fermée : un administrateur existe déjà. '
                            "Créez les comptes suivants depuis l'écran Comptes.",
                    status_code=status.HTTP_409_CONFLICT,
                )
            user = User.objects.create_user(
                username=str(uuid.uuid4())[:30],
                email=data['email'],
                password=data['password'],
                first_name=data['first_name'],
                last_name=data['last_name'],
                role=ADMIN_ROLE,
                status='active',
                is_staff=False,
                is_superuser=False,
            )
        logger.warning('Portail admin : administrateur créé (id=%s, ip=%s, email=%s).',
                       user.pk, client_address(request), user.email)
        # Pas de session ouverte : l'administrateur se connecte ensuite.
        return StandardResponse.render(
            data={'email': user.email},
            message='Compte administrateur créé. Vous pouvez vous connecter.',
            status_code=status.HTTP_201_CREATED,
        )


@method_decorator(csrf_protect, name='dispatch')
class AdminPortalLoginView(AdminPortalView):
    throttle_classes = [LoginAddressThrottle, LoginAccountThrottle]

    def get_throttles(self):
        # GET ne sert qu'à savoir si le portail est actif : pas de quota de connexion.
        return [] if self.request.method == 'GET' else super().get_throttles()

    def get(self, request):
        return StandardResponse.render(data={'enabled': True})

    def post(self, request):
        email = normalize_email(request.data.get('email'))
        password = str(request.data.get('password') or '')
        matches = list(User.objects.filter(email__iexact=email)[:2]) if email else []

        authenticated = None
        if len(matches) == 1:
            authenticated = authenticate(request, username=matches[0].username, password=password)
        else:
            # Même coût qu'une vraie vérification : le temps de réponse ne révèle pas si l'e-mail existe.
            make_password(password)

        # Un non-admin avec le bon mot de passe reçoit exactement la même réponse, sans cookie.
        if authenticated is None or not is_administrator(authenticated):
            return StandardResponse.render(message=GENERIC_LOGIN_ERROR, status_code=status.HTTP_401_UNAUTHORIZED)

        return open_session_response(authenticated)
