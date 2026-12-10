from django.conf import settings
from rest_framework import exceptions
from rest_framework.authentication import TokenAuthentication
from rest_framework.authentication import SessionAuthentication
from django.utils import timezone
from datetime import timedelta


def token_expired(token):
    return token.created <= timezone.now() - timedelta(seconds=settings.AUTH_TOKEN_MAX_AGE)


class BearerOrTokenAuthentication(TokenAuthentication):
    """
    Authentification multi-sources pour DRF :
    1. Header `Authorization: Bearer <token>` (client axios unifié du frontend)
    2. Header `Authorization: Token <token>`  (compatibilité historique DRF)
    3. Cookie HttpOnly `auth_token`           (anti-XSS : le token n'est plus
                                               lisible par du JavaScript injecté)

    Le header est prioritaire ; le cookie sert de repli sécurisé. Un header
    mal formé ne bloque pas la vérification du cookie.
    """

    keywords = ('token', 'bearer')

    def authenticate_credentials(self, key):
        user, token = super().authenticate_credentials(key)
        if token_expired(token):
            raise exceptions.AuthenticationFailed('Session expirée. Veuillez vous reconnecter.')
        return user, token

    def authenticate(self, request):
        auth_header = request.headers.get('Authorization', '')

        if auth_header:
            parts = auth_header.split()
            if len(parts) == 2 and parts[0].lower() in self.keywords:
                try:
                    return self.authenticate_credentials(parts[1])
                except exceptions.AuthenticationFailed:
                    pass  # header invalide -> on tente le cookie avant d'échouer

        # Repli : cookie HttpOnly posé à la connexion (cf. ExternalLoginView)
        cookie_name = getattr(settings, 'AUTH_COOKIE_NAME', 'auth_token')
        token = request.COOKIES.get(cookie_name)
        if token:
            SessionAuthentication().enforce_csrf(request)
            return self.authenticate_credentials(token)

        return None


class OptionalBearerOrTokenAuthentication(BearerOrTokenAuthentication):
    """
    Variante pour les points d'entrée publics (connexion, inscription) : un
    jeton périmé ou inconnu (cookie resté dans le navigateur) donne un
    utilisateur anonyme au lieu d'un 401 « Invalid token ». Un jeton valide
    identifie toujours l'appelant (ex. un administrateur qui crée un compte).
    """

    def authenticate(self, request):
        try:
            return super().authenticate(request)
        except exceptions.AuthenticationFailed:
            return None
