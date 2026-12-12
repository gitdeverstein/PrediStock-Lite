"""Règle d'architecture : `core` est la base technique et n'importe aucune application métier."""
import ast
from pathlib import Path

from django.test import SimpleTestCase, TestCase, override_settings
from rest_framework.test import APIClient

CORE_DIR = Path(__file__).resolve().parent
BUSINESS_APPS = ('accounts', 'catalogue', 'stock', 'commandes', 'forecasting', 'notifications')


def imported_modules(path):
    tree = ast.parse(path.read_text(encoding='utf-8'))
    for node in ast.walk(tree):  # inclut les imports faits dans des fonctions
        if isinstance(node, ast.Import):
            for alias in node.names:
                yield node.lineno, alias.name
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            yield node.lineno, node.module
            if node.module == 'apps':  # `from apps import stock`
                for alias in node.names:
                    yield node.lineno, f'apps.{alias.name}'


class CoreLayeringTests(SimpleTestCase):
    def test_core_does_not_import_business_apps(self):
        violations = []
        for path in sorted(CORE_DIR.rglob('*.py')):
            relative = path.relative_to(CORE_DIR)
            if 'migrations' in relative.parts or relative.name.startswith('test'):
                continue
            for line, module in imported_modules(path):
                parts = module.split('.')
                if parts[0] == 'apps' and len(parts) > 1 and parts[1] in BUSINESS_APPS:
                    violations.append(f'{relative}:{line} importe {module}')
        self.assertEqual(violations, [], 'core ne doit pas dépendre du métier :\n' + '\n'.join(violations))


# Dépendances autorisées entre applications (imports, y compris dans les fonctions).
# Toute autre arête, donc tout cycle, fait échouer le test. `core` n'importe aucune de ces applications.
ALLOWED_DEPENDENCIES = {
    'accounts': set(),
    'catalogue': set(),
    'notifications': {'accounts'},
    'stock': {'accounts', 'catalogue', 'notifications'},
    'commandes': {'accounts', 'catalogue', 'stock'},
    'forecasting': {'accounts', 'catalogue', 'stock', 'notifications'},  # chat : alertes via notifications.selectors
    'reports': {'catalogue', 'stock'},
    # Import complet : écrit dans toutes les applications métier, aucune ne dépend de lui.
    'dataimport': {'accounts', 'catalogue', 'stock', 'commandes', 'forecasting', 'notifications'},
}


class AppDependencyDirectionTests(SimpleTestCase):
    def test_apps_only_depend_downwards(self):
        apps_dir = CORE_DIR.parent
        violations = []
        for app, allowed in ALLOWED_DEPENDENCIES.items():
            for path in sorted((apps_dir / app).rglob('*.py')):
                relative = path.relative_to(apps_dir)
                if 'migrations' in relative.parts or path.name.startswith('test'):
                    continue
                tree = ast.parse(path.read_text(encoding='utf-8'))
                for node in ast.walk(tree):
                    modules = []
                    if isinstance(node, ast.Import):
                        modules = [alias.name for alias in node.names]
                    elif isinstance(node, ast.ImportFrom) and node.module:
                        if node.level == 0:
                            modules = [node.module]
                        elif node.level == 2:  # `from ..autre_app import x`
                            modules = [f'apps.{node.module}']
                    for module in modules:
                        parts = module.split('.')
                        target = parts[1] if parts[0] == 'apps' and len(parts) > 1 else None
                        if target in ALLOWED_DEPENDENCIES and target != app and target not in allowed:
                            violations.append(f'{relative}:{node.lineno} : {app} ne doit pas importer {target}')
        self.assertEqual(violations, [], 'Dépendances interdites entre applications :\n' + '\n'.join(violations))


class StockMovementEntryPointTests(SimpleTestCase):
    """Les écritures sur `MouvementStock` passent par `stock/services.py` (record_movement & co)."""
    MUTATORS = {'create', 'bulk_create', 'update', 'delete', 'get_or_create', 'update_or_create'}
    ALLOWED = {Path('stock/services.py')}

    @staticmethod
    def rooted_at_mouvement_stock(node):
        while isinstance(node, (ast.Call, ast.Attribute)):
            node = node.func if isinstance(node, ast.Call) else node.value
        return isinstance(node, ast.Name) and node.id == 'MouvementStock'

    def test_only_services_write_movements(self):
        apps_dir = CORE_DIR.parent
        violations = []
        for path in sorted(apps_dir.rglob('*.py')):
            relative = path.relative_to(apps_dir)
            if 'migrations' in relative.parts or path.name.startswith('test') or relative in self.ALLOWED:
                continue
            for node in ast.walk(ast.parse(path.read_text(encoding='utf-8'))):
                if not isinstance(node, ast.Call):
                    continue
                direct = isinstance(node.func, ast.Name) and node.func.id == 'MouvementStock'
                mutation = (isinstance(node.func, ast.Attribute) and node.func.attr in self.MUTATORS
                            and self.rooted_at_mouvement_stock(node.func.value))
                if direct or mutation:
                    violations.append(f'{relative}:{node.lineno}')
        self.assertEqual(violations, [], 'Utiliser stock.services.record_movement :\n' + '\n'.join(violations))


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class ActivityHookTests(TestCase):
    def test_crud_action_creates_a_notification(self):
        """`core` n'importe plus `notifications` : le journal est branché via `ready()`."""
        from apps.accounts.models import User
        from apps.notifications.models import Notification
        admin = User.objects.create_user(username='adm', email='adm@example.invalid', role='Administrateur')
        client = APIClient()
        client.force_authenticate(admin)
        response = client.post('/api/accounts/roles/', {'name': 'Auditeur'}, format='json')
        self.assertEqual(response.status_code, 201)
        self.assertTrue(Notification.objects.filter(utilisateur=admin, titre__startswith='Création — Role').exists())


class JobRegistryTests(SimpleTestCase):
    def test_business_apps_register_their_job_kinds(self):
        """Sans enregistrement au démarrage, le worker marquerait tous les jobs en échec."""
        from apps.core.jobs import job_confirmer, registered_job_kinds
        self.assertTrue({'ocr', 'forecast', 'import'} <= registered_job_kinds())
        self.assertIsNotNone(job_confirmer('ocr'))
        self.assertIsNone(job_confirmer('forecast'))
        self.assertIsNone(job_confirmer('inconnu'))
