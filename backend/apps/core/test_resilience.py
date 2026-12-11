"""Résilience : la base supporte une coupure de courant et se sauvegarde sans bloquer l'application."""
import os
import tempfile

from django.conf import settings
from django.db.backends.sqlite3.base import DatabaseWrapper
from django.test import SimpleTestCase


class SqliteDurabilityTests(SimpleTestCase):
    def open_file_database(self):
        directory = tempfile.mkdtemp()
        self.addCleanup(lambda: [os.remove(os.path.join(directory, f)) for f in os.listdir(directory)] and os.rmdir(directory))
        config = {**settings.DATABASES['default'], 'NAME': os.path.join(directory, 'db.sqlite3')}
        wrapper = DatabaseWrapper(config, alias='resilience')
        wrapper.ensure_connection()
        self.addCleanup(wrapper.close)
        return wrapper

    def pragma(self, wrapper, name):
        with wrapper.cursor() as cursor:
            cursor.execute(f'PRAGMA {name}')
            return cursor.fetchone()[0]

    def test_file_database_uses_wal_journal(self):
        """WAL : une sauvegarde à chaud lit la base sans bloquer les écritures."""
        self.assertEqual(self.pragma(self.open_file_database(), 'journal_mode'), 'wal')

    def test_every_commit_is_flushed_to_disk(self):
        """synchronous=FULL (2) : une transaction validée survit à une coupure de courant."""
        self.assertEqual(self.pragma(self.open_file_database(), 'synchronous'), 2)
