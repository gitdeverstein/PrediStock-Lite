"""Isolated unit-test defaults: no live email/network or production media writes."""
from tempfile import TemporaryDirectory
from unittest.mock import patch
from django.test.runner import DiscoverRunner
from django.test import override_settings


class IsolatedTestRunner(DiscoverRunner):
    def setup_test_environment(self, **kwargs):
        super().setup_test_environment(**kwargs)
        self.media = TemporaryDirectory(prefix='predistock-tests-')
        self.overrides = override_settings(MEDIA_ROOT=self.media.name,
            PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
        self.overrides.enable()
        self.patches = [patch('smtplib.SMTP'), patch('socket.socket.connect', side_effect=RuntimeError('Network disabled in unit tests'))]
        for mock in self.patches:
            mock.start()

    def teardown_test_environment(self, **kwargs):
        for mock in reversed(self.patches):
            mock.stop()
        self.overrides.disable()
        self.media.cleanup()
        super().teardown_test_environment(**kwargs)
