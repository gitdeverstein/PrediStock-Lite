"""`manage.py preparer_donnees_test` : crée les comptes cités par le jeu de données de test.

Les comptes n'ont aucun mot de passe utilisable (personne ne peut s'y connecter) ; un administrateur
peut en définir un ensuite avec `manage.py changepassword <identifiant>`. Un compte existant n'est pas modifié.
"""
from django.core.management.base import BaseCommand
from django.db import transaction

from apps.accounts.models import User
from apps.dataimport.format import TEST_USERS


class Command(BaseCommand):
    help = 'Crée les comptes de test (sans mot de passe utilisable) cités par le jeu de données.'

    @transaction.atomic
    def handle(self, *args, **options):
        for username, role in TEST_USERS:
            if User.objects.filter(username=username).exists():
                self.stdout.write(f'{username} : existe déjà, inchangé')
                continue
            user = User(username=username, email=f'{username}@example.invalid', role=role,
                        first_name='Compte', last_name='de test', phone=None, status='active')
            user.set_unusable_password()
            user.save()
            self.stdout.write(f'{username} : créé ({role})')
