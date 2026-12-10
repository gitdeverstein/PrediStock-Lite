class RoleRequiredMiddleware:
    """
    Middleware de contrôle des rôles.
    La logique métier sera implémentée quand le système de rôles sera finalisé
    dans apps.accounts.
    """
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        return self.get_response(request)


class SecurityPolicyMiddleware:
    """Defence in depth when Django serves media; the proxy must match this policy."""
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        from django.conf import settings
        from django.http import HttpResponseNotFound
        from urllib.parse import urlsplit
        media_path = urlsplit(settings.MEDIA_URL).path.rstrip('/') + '/'
        private_prefixes = (media_path + 'data_imports/', media_path + 'recommandation/donnee_appui/', media_path + 'pdf_uploads/')
        if request.path.startswith(private_prefixes):
            return HttpResponseNotFound()
        response = self.get_response(request)
        if settings.CSP_REPORT_ONLY:
            response['Content-Security-Policy-Report-Only'] = settings.CSP_REPORT_ONLY
        return response
