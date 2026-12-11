"""API d'administration de la configuration IA (`/api/core/llm/`).

Tout est réservé aux administrateurs, sauf `status/` (un simple booléen pour les utilisateurs connectés). La clé API
n'est jamais renvoyée : l'état ne contient que sa forme masquée. Les erreurs portent un `code` stable (traduit par
l'interface) et un message en français ; aucun message ne contient la clé ni le texte du fournisseur.
"""
from django.utils.decorators import method_decorator
from django.views.decorators.debug import sensitive_post_parameters
from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

from apps.core.permissions import IsAdministrator
from apps.core.throttling import LLMConfigThrottle
from apps.core.utils import StandardResponse

from . import service, usage
from .providers import PROVIDER_PREFIXES, PROVIDERS, ProviderError
from .service import LLMConfigError

# code -> (statut HTTP, message)
ERRORS = {
    'invalid_format': (400, "Format de clé invalide : 16 à 300 caractères (lettres, chiffres, point, tiret, souligné)."),
    'unsupported_provider': (400, "Fournisseur non pris en charge."),
    'invalid_key': (400, "Clé refusée par le fournisseur. Vérifiez la clé et le fournisseur choisi."),
    'rate_limited': (429, "Le fournisseur limite temporairement les requêtes. Réessayez plus tard."),
    'unreachable': (502, "Fournisseur injoignable. Réessayez dans un moment."),
    'bad_response': (502, "Réponse inattendue du fournisseur."),
    'timeout': (502, "Le fournisseur n'a pas répondu à temps."),
    'incomplete': (502, "Réponse incomplète du fournisseur."),
    'encryption_unavailable': (503, "Saisie impossible : LLM_CONFIG_ENCRYPTION_KEY est absente ou invalide dans "
                                    "backend/.env (voir .env.example)."),
    'no_models': (400, "Cette clé ne donne accès à aucun modèle de génération de texte."),
    'not_configured': (404, "Aucune clé enregistrée."),
    'single_model': (409, "Un seul modèle est disponible pour cette clé : il est déjà sélectionné."),
    'unknown_model': (400, "Ce modèle ne figure pas dans la liste détectée. Actualisez la liste."),
    'key_unreadable': (409, "La clé enregistrée est illisible (clé de chiffrement modifiée). Saisissez-la de nouveau."),
    'privacy_not_accepted': (400, "Vous devez accepter que le texte tapé dans le chat soit envoyé au fournisseur."),
}


def _error(code):
    http_status, message = ERRORS.get(code, (500, "Erreur inattendue."))
    return StandardResponse.render(data={'code': code}, message=message, status_code=http_status)


class AdminAPIView(APIView):
    permission_classes = [IsAuthenticated, IsAdministrator]


def _state():
    data = service.public_state()
    data['providers'] = [{'id': provider.id, 'label': provider.label} for provider in PROVIDERS.values()]
    data['provider_hints'] = [{'prefix': prefix, 'provider': provider} for prefix, provider in PROVIDER_PREFIXES]
    return data


class ConfigView(AdminAPIView):
    def get(self, request):
        return StandardResponse.render(data=_state())


class KeySerializer(serializers.Serializer):
    provider = serializers.CharField(max_length=20)
    api_key = serializers.CharField(max_length=400, trim_whitespace=False, write_only=True)


class KeyView(AdminAPIView):
    throttle_classes = [LLMConfigThrottle]

    @method_decorator(sensitive_post_parameters('api_key'))
    def dispatch(self, *args, **kwargs):
        return super().dispatch(*args, **kwargs)

    def get_throttles(self):
        return super().get_throttles() if self.request.method == 'POST' else []

    def post(self, request):
        serializer = KeySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        provider = serializer.validated_data['provider']
        try:
            service.save_key(provider, serializer.validated_data['api_key'], request.user)
        except (ProviderError, LLMConfigError) as error:
            service.audit_failure('save_key', request.user, provider, error.code)
            return _error(error.code)
        return StandardResponse.render(data=_state(), message="Clé vérifiée et enregistrée.")

    def delete(self, request):
        service.delete_key(request.user)
        return StandardResponse.render(data=_state(), message="Clé supprimée.")


class RefreshView(AdminAPIView):
    throttle_classes = [LLMConfigThrottle]

    def post(self, request):
        try:
            config = service.refresh_models(request.user)
        except (ProviderError, LLMConfigError) as error:
            service.audit_failure('refresh_models', request.user, getattr(service.get_active_config(), 'provider', ''),
                                  error.code)
            return _error(error.code)
        return StandardResponse.render(data=_state(), message="Liste des modèles actualisée.")


class ModelSerializer(serializers.Serializer):
    model = serializers.CharField(max_length=200)


class ModelView(AdminAPIView):
    def put(self, request):
        serializer = ModelSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            service.select_model(serializer.validated_data['model'], request.user)
        except LLMConfigError as error:
            return _error(error.code)
        return StandardResponse.render(data=_state(), message="Modèle sélectionné.")


class ChatSerializer(serializers.Serializer):
    enabled = serializers.BooleanField()
    accept_privacy = serializers.BooleanField(required=False, default=False)


class ChatSwitchView(AdminAPIView):
    def put(self, request):
        serializer = ChatSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            service.set_chat_enabled(serializer.validated_data['enabled'], request.user,
                                     serializer.validated_data['accept_privacy'])
        except LLMConfigError as error:
            return _error(error.code)
        return StandardResponse.render(data=_state(), message="Réglage du chat enregistré.")


class UsageView(AdminAPIView):
    PERIODS = {'7d': 7, '30d': 30}

    def get(self, request):
        period = request.query_params.get('period', '7d')
        if period not in self.PERIODS:
            return StandardResponse.render(data={'code': 'invalid_period'}, message="Période : 7d ou 30d.",
                                           status_code=status.HTTP_400_BAD_REQUEST)
        return StandardResponse.render(data=usage.usage_summary(self.PERIODS[period]))


class StatusView(APIView):
    """Pour tous les utilisateurs connectés : seulement « une IA est-elle prête ? », jamais le modèle ni le fournisseur."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        config = service.get_active_config()
        return StandardResponse.render(data={'configured': bool(config and config.selected_model)})
