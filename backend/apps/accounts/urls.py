from django.urls import path, include
from rest_framework.authtoken.views import ObtainAuthToken
from apps.core.throttling import LoginAddressThrottle, LoginAccountThrottle
from apps.core.authentication import token_expired
from rest_framework.authtoken.models import Token

class ThrottledAuthToken(ObtainAuthToken):
    throttle_classes = [LoginAddressThrottle, LoginAccountThrottle]

    def post(self, request, *args, **kwargs):
        response = super().post(request, *args, **kwargs)
        token = Token.objects.get(key=response.data['token'])
        if token_expired(token):
            user = token.user
            token.delete()
            replacement, _ = Token.objects.get_or_create(user=user)
            response.data['token'] = replacement.key
        return response
from rest_framework.routers import DefaultRouter
from .admin_portal import AdminPortalLoginView, AdminPortalRegisterView
from .views import (
    CsrfView,
    RegisterView, LogoutView, ProfileView,
    CheckAvailabilityView,
    ExternalLoginView,
    UserViewSet, RoleViewSet,
)

router = DefaultRouter()
router.register(r'users', UserViewSet, basename='user')
router.register(r'roles', RoleViewSet, basename='role')

urlpatterns = [
    path('token/', ThrottledAuthToken.as_view(), name='api_token'),
    path('csrf/', CsrfView.as_view(), name='api_csrf'),
    path('login/',              ExternalLoginView.as_view(),     name='login'),
    path('logout/',             LogoutView.as_view(),            name='api_logout'),
    path('register/',           RegisterView.as_view(),          name='api_register'),
    path('profile/',            ProfileView.as_view(),           name='api_profile'),
    path('check-availability/', CheckAvailabilityView.as_view(), name='api_check_availability'),
    path('admin-portal/register/', AdminPortalRegisterView.as_view(), name='admin_portal_register'),
    path('admin-portal/login/',    AdminPortalLoginView.as_view(),    name='admin_portal_login'),
    path('',                    include(router.urls)),
]
