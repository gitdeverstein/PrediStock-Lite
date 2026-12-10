from django.dispatch import Signal

# Émis quand un utilisateur connecté crée un compte. `accounts` ne connaît pas
# ses abonnés (ex. `notifications`), ce qui évite un import de l'un vers l'autre.
account_created_by_admin = Signal()  # arguments : creator, user
