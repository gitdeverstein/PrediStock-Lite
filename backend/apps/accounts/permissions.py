from rest_framework.permissions import BasePermission, SAFE_METHODS


from apps.core.permissions import is_administrator  # noqa: F401  (réexport : défini dans core)


class IsApplicationAdministrator(BasePermission):
    message = "Cette opération est réservée aux administrateurs."

    def has_permission(self, request, view):
        return is_administrator(request.user)


class IsDocumentOwnerOrAdministrator(BasePermission):
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated)

    def has_object_permission(self, request, view, obj):
        if request.method in SAFE_METHODS or is_administrator(request.user):
            return True
        document = getattr(obj, 'donnee_vente', None) or getattr(obj, 'bon_commande', None) or obj
        return getattr(document, 'utilisateur_id', None) == request.user.pk
