from rest_framework import serializers
from .models import Role
from apps.accounts.models import User
from .permissions import is_administrator
import secrets
import string
from django.db.models import Q
import uuid
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = (
            'id', 'first_name', 'last_name', 'email', 'phone',
            'created_at', 'role', 'department', 'location', 'status',
            'permissions', 'biography', 'updated_at', 'avatar'
        )
        read_only_fields = ('id', 'created_at', 'username')


VALID_ROLES = ["Administrateur", "Gestionnaire de Stock", "Analyste de Données", "Utilisateur", "Invité"]
VALID_STATUSES = ["active", "inactive"]


def other_active_admin_exists(excluded_pk):
    return User.objects.filter(is_active=True).filter(
        Q(is_superuser=True) | Q(role='Administrateur')
    ).exclude(pk=excluded_pk).exists()


def check_admin_loss(instance, request, loses_admin):
    """Empêche un administrateur de se retirer ses droits ou de supprimer le dernier administrateur."""
    if not loses_admin or not is_administrator(instance):
        return
    if request is not None and request.user.pk == instance.pk:
        raise serializers.ValidationError("Vous ne pouvez pas désactiver, rétrograder ou supprimer votre propre compte.")
    if not other_active_admin_exists(instance.pk):
        raise serializers.ValidationError("Il doit rester au moins un administrateur actif.")


class AdminUserSerializer(UserSerializer):
    """Modification d'un compte par un administrateur (rôle et statut contrôlés)."""

    def validate_role(self, value):
        if value not in VALID_ROLES:
            raise serializers.ValidationError(f"Le rôle doit être l'un des suivants : {VALID_ROLES}")
        return value

    def validate_status(self, value):
        if value not in VALID_STATUSES:
            raise serializers.ValidationError(f"Le statut doit être l'un des suivants : {VALID_STATUSES}")
        return value

    def validate(self, attrs):
        instance = self.instance
        if instance is not None:
            new_role = attrs.get('role', instance.role)
            new_status = attrs.get('status', instance.status)
            keeps_admin_role = instance.is_superuser or new_role == 'Administrateur'
            check_admin_loss(
                instance, self.context.get('request'),
                loses_admin=not keeps_admin_role or new_status != 'active',
            )
        return attrs


class ProfileSerializer(UserSerializer):
    class Meta(UserSerializer.Meta):
        read_only_fields = UserSerializer.Meta.read_only_fields + ('role', 'permissions', 'status')

    def validate(self, attrs):
        if {'role', 'permissions', 'status'} & self.initial_data.keys():
            raise serializers.ValidationError("Les droits et le statut ne sont pas modifiables depuis le profil.")
        return attrs


class RegisterSerializer(serializers.ModelSerializer):
    temporaryPassword = serializers.BooleanField(default=True, required=False)
    email = serializers.EmailField(required=True)
    password = serializers.CharField(write_only=True, required=False)  # ← ajouter
    permissions = serializers.ListField(
        child=serializers.CharField(), allow_empty=True, required=False
    )

    class Meta:
        model = User
        fields = (
            'email', 'first_name', 'last_name', 'phone', 'role', 'department',
            'location', 'status', 'permissions', 'temporaryPassword',
            'biography', 'password'  # ← ajouter
        )

    def validate_email(self, value):
        if not value or not value.strip():
            raise serializers.ValidationError(
                "L'email est obligatoire et ne peut pas être vide."
            )
        if User.objects.filter(email=value).exists():
            raise serializers.ValidationError(
                "Un utilisateur avec cet email existe déjà."
            )
        return value

    def validate_role(self, value):
        valid_roles = ["Administrateur", "Gestionnaire de Stock", "Analyste de Données", "Utilisateur", "Invité"]
        if value not in valid_roles:
            raise serializers.ValidationError(
                f"Le rôle doit être l'un des suivants : {valid_roles}"
            )
        return value

    def validate_permissions(self, value):
        if not isinstance(value, list):
            raise serializers.ValidationError(
                "Les permissions doivent être une liste de chaînes."
            )
        valid_permissions = [
            'dashboard_view', 'inventory_view', 'forecasting_view', 'reports_generate',
            'user_management', 'system_settings', 'data_import', 'models_configure'
        ]
        for perm in value:
            if perm not in valid_permissions:
                raise serializers.ValidationError(f"Permission non valide : {perm}")
        return value

    def validate(self, attrs):
        request = self.context.get('request')
        if not is_administrator(getattr(request, 'user', None)):
            if attrs.get('role', 'Utilisateur') != 'Utilisateur' or attrs.get('permissions'):
                raise serializers.ValidationError("L'inscription publique ne peut pas accorder de privilèges.")
            attrs.update(role='Utilisateur', permissions=[], status='active')
        if attrs.get('password'):
            candidate = User(email=attrs.get('email', ''), first_name=attrs.get('first_name', ''), last_name=attrs.get('last_name', ''))
            try:
                validate_password(attrs['password'], user=candidate)
            except DjangoValidationError as exc:
                raise serializers.ValidationError({'password': list(exc.messages)}) from exc
        return attrs

    # apps/accounts/serializers.py — dans create()
    def create(self, validated_data):
        password = validated_data.pop('password', None)
        temporary_password = None

        if validated_data.get('temporaryPassword', False):
            temporary_password = ''.join(
                secrets.choice(string.ascii_letters + string.digits) for _ in range(12)
            )
        elif password:
            temporary_password = None  # mot de passe fourni directement
        else:
            raise serializers.ValidationError(
                {"password": "Un mot de passe ou temporaryPassword=True est requis."}
            )

        user = User(
            email=validated_data['email'],
            username=str(uuid.uuid4())[:30],
            first_name=validated_data.get('first_name', ''),
            last_name=validated_data.get('last_name', ''),
            phone=validated_data.get('phone') or None,
            role=validated_data.get('role', 'Utilisateur'),
            department=validated_data.get('department', ''),
            location=validated_data.get('location', ''),
            status=validated_data.get('status', 'active'),
            permissions=','.join(validated_data.get('permissions', [])),
            temporaryPassword=validated_data.get('temporaryPassword', False),
            biography=validated_data.get('biography', ''),
        )
        user.set_password(password or temporary_password)
        user.save()
        return user, temporary_password
    
class RoleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Role
        fields = '__all__'
