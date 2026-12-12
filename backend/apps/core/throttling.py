"""Request-rate controls. Use a shared cache at the deployment boundary."""
import hashlib
from rest_framework.throttling import SimpleRateThrottle


class LoginAddressThrottle(SimpleRateThrottle):
    scope = 'login_address'

    def get_cache_key(self, request, view):
        return self.cache_format % {'scope': self.scope, 'ident': self.get_ident(request)}


class LoginAccountThrottle(SimpleRateThrottle):
    scope = 'login_account'

    def get_cache_key(self, request, view):
        identity = str(request.data.get('email') or request.data.get('username') or '').strip().casefold()
        if not identity:
            return None
        digest = hashlib.sha256(identity.encode('utf-8')).hexdigest()
        return self.cache_format % {'scope': self.scope, 'ident': digest}


class RegistrationThrottle(LoginAddressThrottle):
    scope = 'registration'


class AdminSetupThrottle(LoginAddressThrottle):
    """Création d'administrateur par le portail caché : quelques tentatives par heure et par IP."""
    scope = 'admin_setup'


class ProcessingThrottle(SimpleRateThrottle):
    scope = 'processing'

    def get_cache_key(self, request, view):
        ident = f'user-{request.user.pk}' if request.user.is_authenticated else self.get_ident(request)
        return self.cache_format % {'scope': self.scope, 'ident': ident}


class ChatThrottle(ProcessingThrottle):
    """Questions posées au chat, par utilisateur."""
    scope = 'chat'


class LLMProbeThrottle(ProcessingThrottle):
    """Test de lecture d'images (consomme des tokens) : quelques essais par heure et par administrateur."""
    scope = 'llm_probe'


class LLMConfigThrottle(ProcessingThrottle):
    """Saisie, vérification et actualisation de la clé IA : quelques tentatives par heure et par administrateur."""
    scope = 'llm_config'


class DataImportThrottle(ProcessingThrottle):
    """Import complet : envoi d'un classeur et lancement, par administrateur."""
    scope = 'data_import'
