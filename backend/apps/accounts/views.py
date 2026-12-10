#import json

from django.conf import settings
from django.contrib.auth import authenticate
from django.utils import timezone
from django.middleware.csrf import get_token
from django.views.decorators.csrf import csrf_protect
from django.utils.decorators import method_decorator
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated, AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.parsers import MultiPartParser, FormParser

from apps.core.emailor import send_email_to_user
from apps.core.views import GenericCRUDViewSet
from apps.core.utils import StandardResponse
from .signals import account_created_by_admin
from .models import User, Role
from rest_framework.exceptions import PermissionDenied, ValidationError as DRFValidationError
from .serializers import (
    UserSerializer, ProfileSerializer, RegisterSerializer, RoleSerializer,
    AdminUserSerializer, check_admin_loss,
)
from .permissions import IsApplicationAdministrator
from apps.core.throttling import LoginAddressThrottle, LoginAccountThrottle, RegistrationThrottle
from apps.core.authentication import OptionalBearerOrTokenAuthentication, token_expired


# ─── Cookie d'authentification HttpOnly (anti-XSS) ──────────
def _set_auth_cookie(response: Response, token_key: str) -> Response:
    """Dépose le token DRF dans un cookie HttpOnly (illisible par le JS de la page)."""
    response.set_cookie(
        getattr(settings, 'AUTH_COOKIE_NAME', 'auth_token'),
        token_key,
        max_age=getattr(settings, 'AUTH_COOKIE_AGE', 60 * 60 * 24 * 7),
        path='/',
        httponly=True,                                              # anti-XSS
        secure=getattr(settings, 'AUTH_COOKIE_SECURE', False),      # True en prod HTTPS
        samesite=getattr(settings, 'AUTH_COOKIE_SAMESITE', 'Lax'),  # mitigation CSRF
    )
    return response


def open_session_response(user) -> Response:
    """Ouvre la session d'un utilisateur authentifié : `last_login`, jeton renouvelé s'il a expiré, cookie HttpOnly.

    Partagé par `/login` et le portail administrateur.
    """
    user.last_login = timezone.now()
    user.save(update_fields=['last_login'])
    token, _ = Token.objects.get_or_create(user=user)
    if token_expired(token):
        token.delete()
        token, _ = Token.objects.get_or_create(user=user)
    response = StandardResponse.render(
        data={
            'user': UserSerializer(user).data,
        },
        message='Authentification réussie.',
        status_code=status.HTTP_200_OK
    )
    # Le token est aussi déposé en cookie HttpOnly : le frontend n'a plus
    # besoin de le stocker dans localStorage (protection anti-XSS).
    return _set_auth_cookie(response, token.key)


def _delete_auth_cookie(response: Response) -> Response:
    response.delete_cookie(getattr(settings, 'AUTH_COOKIE_NAME', 'auth_token'), path='/')
    return response


@method_decorator(csrf_protect, name='dispatch')
class RegisterView(APIView):
    # Un administrateur connecté doit rester identifié (rôle choisi, notification) ; un jeton périmé reste anonyme.
    authentication_classes = [OptionalBearerOrTokenAuthentication]
    permission_classes = [AllowAny]
    throttle_classes = [RegistrationThrottle]

    def post(self, request):
        serializer = RegisterSerializer(data=request.data, context={'request': request})
        if serializer.is_valid():
            user, temp_password = serializer.save()

            # Notification seulement si un user est connecté (admin qui crée un compte)
            if request.user.is_authenticated:
                account_created_by_admin.send(sender=RegisterView, creator=request.user, user=user)

            response_data = {
                'user': UserSerializer(user).data,
            }
            if temp_password:
                try:
                    send_email_to_user(
                        email_receiver=user.email,
                        temp_password=temp_password
                    )
                    if request.user.is_authenticated:
                        response_data['temporary_password'] = temp_password
                except Exception:
                    response_data['warning'] = "Échec de l’envoi de l’email."

            return StandardResponse.render(
                data=response_data,
                message='Utilisateur créé avec succès.',
                status_code=status.HTTP_201_CREATED
            )

        return StandardResponse.render(
            data=serializer.errors,
            message="Données invalides.",
            status_code=status.HTTP_400_BAD_REQUEST
        )


@method_decorator(csrf_protect, name='dispatch')
class ExternalLoginView(APIView):
    # Pas d'authentification : un cookie auth_token périmé ne doit pas bloquer la connexion (401 « Invalid token »).
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [LoginAddressThrottle, LoginAccountThrottle]

    def post(self, request):
        email = request.data.get('email')
        password = request.data.get('password')

        try:
            user = User.objects.get(email=email)
        except User.DoesNotExist:
            return StandardResponse.render(
                message='Email ou mot de passe incorrect.',
                status_code=status.HTTP_401_UNAUTHORIZED
            )

        authenticated = authenticate(request, username=user.username, password=password)
        if authenticated is None:
            return StandardResponse.render(
                message='Email ou mot de passe incorrect.',
                status_code=status.HTTP_401_UNAUTHORIZED
            )

        return open_session_response(authenticated)


class CsrfView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        return StandardResponse.render(data={'csrfToken': get_token(request)})


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        try:
            request.user.auth_token.delete()
            response = StandardResponse.render(message='Déconnexion réussie.', status_code=status.HTTP_200_OK)
            return _delete_auth_cookie(response)
        except Exception:
            return StandardResponse.render(
                message='Erreur lors de la déconnexion.',
                status_code=status.HTTP_400_BAD_REQUEST
            )


class ProfileView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def get(self, request):
        return StandardResponse.render(
            data=UserSerializer(request.user).data,
            message="Profil récupéré",
            status_code=status.HTTP_200_OK
        )

    def put(self, request):
        serializer = ProfileSerializer(request.user, data=request.data, partial=True, context={'request': request})
        if serializer.is_valid():
            serializer.save()
            return StandardResponse.render(
                data=serializer.data,
                message="Profil mis à jour avec succès",
                status_code=status.HTTP_200_OK
            )
        return StandardResponse.render(
            data=serializer.errors,
            message="Erreur lors de la mise à jour du profil",
            status_code=status.HTTP_400_BAD_REQUEST
        )

    def patch(self, request):
        return self.put(request)


class CheckAvailabilityView(APIView):
    permission_classes = [IsApplicationAdministrator]

    def post(self, request):
        errors = []
        response_data = {}

        email = request.data.get('email')
        phone = request.data.get('phone')
        first_name = request.data.get('first_name')
        last_name = request.data.get('last_name')

        if email and User.objects.filter(email=email).exists():
            response_data['email_available'] = False
            errors.append('Cet email est déjà utilisé.')

        if phone and User.objects.filter(phone=phone).exists():
            response_data['phone_available'] = False
            errors.append('Ce numéro de téléphone est déjà utilisé.')

        if first_name and last_name and User.objects.filter(
            first_name=first_name, last_name=last_name
        ).exists():
            response_data['name_available'] = False
            errors.append('Cette combinaison nom/prénom est déjà utilisée.')

        response_data['errors'] = errors
        return StandardResponse.render(
            data=response_data,
            message='Vérification effectuée' if not errors else 'Données déjà utilisées',
            status_code=status.HTTP_400_BAD_REQUEST if errors else status.HTTP_200_OK
        )


class UserViewSet(GenericCRUDViewSet):
    model = User
    queryset = User.objects.all().order_by('-id')
    serializer_class = AdminUserSerializer
    permission_classes = [IsApplicationAdministrator]
    http_method_names = ['get', 'put', 'patch', 'delete', 'head', 'options']

    def perform_destroy(self, instance):
        try:
            check_admin_loss(instance, self.request, loses_admin=True)
        except DRFValidationError as exc:
            raise PermissionDenied(exc.detail[0] if isinstance(exc.detail, list) else exc.detail)
        super().perform_destroy(instance)


class RoleViewSet(GenericCRUDViewSet):
    model = Role
    queryset = Role.objects.all().order_by('id')
    serializer_class = RoleSerializer
    permission_classes = [IsApplicationAdministrator]
