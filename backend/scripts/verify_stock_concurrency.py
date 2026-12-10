"""Regression check using independent connections to a temporary SQLite file.

Run with backend/venv-django/Scripts/python.exe backend/scripts/verify_stock_concurrency.py.
The development database is never opened by this script.
"""
import os
from pathlib import Path
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')

from django.conf import settings


def main():
    with tempfile.TemporaryDirectory(prefix='predistock-concurrency-') as directory:
        settings.DATABASES['default']['NAME'] = Path(directory) / 'stock.sqlite3'
        settings.ALLOWED_HOSTS = ['testserver']
        import django
        django.setup()
        from django.core.management import call_command
        from django.db import close_old_connections, connections
        from rest_framework.test import APIClient
        from apps.accounts.models import User
        from apps.catalogue.models import Product
        from apps.stock.models import MouvementStock

        assert Path(connections['default'].settings_dict['NAME']).parent == Path(directory)
        call_command('migrate', verbosity=0, interactive=False)
        user = User.objects.create_user(username='concurrency', role='Utilisateur')

        def simultaneous_requests(path, payload):
            barrier = Barrier(2)

            def send():
                close_old_connections()
                try:
                    client = APIClient()
                    client.force_authenticate(user)
                    barrier.wait(timeout=10)
                    return client.post(path, payload, format='json').status_code
                finally:
                    connections.close_all()

            with ThreadPoolExecutor(max_workers=2) as pool:
                pending = [pool.submit(send) for _ in range(2)]
                return sorted(future.result(timeout=30) for future in pending)

        try:
            for iteration in range(3):
                product = Product.objects.create(name=f'Concurrent {iteration}', sku=f'C{iteration}', current_stock=100, price=1)
                statuses = simultaneous_requests('/api/stock/mouvements/', {
                    'produit': product.pk, 'quantity': 60, 'movement_type': 'OUT',
                })
                assert statuses == [201, 400], statuses
                product.refresh_from_db()
                assert product.current_stock == 40, product.current_stock
                movement = MouvementStock.objects.get(produit=product)
                statuses = simultaneous_requests(f'/api/stock/mouvements/{movement.pk}/annuler/', {})
                assert statuses == [200, 400], statuses
                product.refresh_from_db()
                assert product.current_stock == 100, product.current_stock
                assert MouvementStock.objects.filter(annule=movement).count() == 1
            print('OK: 3 concurrent withdrawal pairs and 3 concurrent cancellation pairs.')
        finally:
            connections.close_all()


if __name__ == '__main__':
    main()
