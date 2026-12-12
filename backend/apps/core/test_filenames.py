"""Règle de nommage des fichiers téléchargés. Les cas sont partagés avec le frontend."""
import json
from datetime import date, timedelta
from pathlib import Path

from django.test import SimpleTestCase

from apps.core.filenames import report_filename, user_day

CASES = json.loads(Path(__file__).with_name('filename_cases.json').read_text(encoding='utf-8'))


class ReportFilenameTests(SimpleTestCase):
    def test_shared_cases(self):
        day = date.fromisoformat(CASES['date'])
        for title, ext, expected in CASES['cases']:
            with self.subTest(title=title):
                self.assertEqual(report_filename(title, ext, day), expected)

    def test_a_title_that_is_not_text_gets_the_fallback_name(self):
        for title in (None, 12, ['a'], {'a': 1}):
            with self.subTest(title=title):
                self.assertEqual(report_filename(title, 'pdf', date(2026, 1, 5)), 'rapport_05_01_2026.pdf')

    def test_user_day_is_accepted_one_day_around_the_server_date(self):
        today = date.today()
        for day in (today - timedelta(days=1), today, today + timedelta(days=1)):
            self.assertEqual(user_day(day.isoformat()), day)

    def test_user_day_falls_back_to_the_server_date(self):
        today = date.today()
        for value in (None, '', 'demain', '2026-13-45', '../..', 20261212, (today - timedelta(days=30)).isoformat()):
            with self.subTest(value=value):
                self.assertEqual(user_day(value), today)
