"""Serveur jetable des tests navigateur : base neuve dans E2E_DIR, données de test, puis runserver.

Lancé par frontend/playwright.config.ts, qui fournit E2E_DIR, E2E_PORT et E2E_PASSWORD.
"""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ['DJANGO_SETTINGS_MODULE'] = 'config.settings_e2e'

import django  # noqa: E402

django.setup()

from django.conf import settings  # noqa: E402
from django.core.management import call_command  # noqa: E402

from apps.accounts.models import User  # noqa: E402
from apps.catalogue.models import Category, Product, Supplier  # noqa: E402

# Un produit par scénario : les tests ne se partagent aucun stock.
PRODUCTS = {
    'E2E achat livre': 0,
    'E2E achat annule': 0,
    'E2E reappro': 0,
    'E2E vente livree': 20,
    'E2E vente annulee': 20,
    'E2E achat supprime': 0,
}


def seed():
    User.objects.create_user(username='e2e_admin', email='e2e@example.invalid',
                             password=os.environ['E2E_PASSWORD'], role='Administrateur')
    category = Category.objects.create(name='E2E')
    supplier = Supplier.objects.create(name='Fournisseur E2E')
    for index, (name, stock) in enumerate(PRODUCTS.items(), start=1):
        product = Product.objects.create(name=name, sku=f'E2E-{index}', price=1000, current_stock=stock,
                                         category=category, supplier=supplier)
        supplier.products.add(product)


if __name__ == '__main__':
    database = Path(settings.DATABASES['default']['NAME'])
    database.parent.mkdir(parents=True, exist_ok=True)
    for suffix in ('', '-wal', '-shm'):
        Path(f'{database}{suffix}').unlink(missing_ok=True)
    call_command('migrate', interactive=False, verbosity=0)
    seed()
    call_command('runserver', f"127.0.0.1:{os.environ['E2E_PORT']}", use_reloader=False)
