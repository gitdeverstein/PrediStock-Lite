"""Tâche Django Q d'import complet (type `full_import`)."""
from apps.accounts.models import User
from apps.core.permissions import is_administrator

from . import staging
from .service import REPLACE, ImportRefused, audit, execute

KIND = 'full_import'
MAX_ISSUES = 200
MAX_SKIPPED = 50_000
#: Avancement affiché au début de chaque étape ; l'insertion occupe le reste.
STEP_PERCENT = {'validation': 5, 'sauvegarde': 15, 'suppression': 30, 'insertion': 35}


def replace_enabled():
    from django.conf import settings
    return settings.FULL_IMPORT_REPLACE_ENABLED


def _failure(message, issues=()):
    return {'status': 'FAILED', 'message': message, 'issues': [issue.as_dict() for issue in issues[:MAX_ISSUES]]}


def run_full_import(params, user_id):
    token, mode = params['token'], params['mode']
    # Les droits et le réglage sont revérifiés ici : la tâche peut attendre, ou être relancée.
    user = User.objects.filter(pk=user_id).first()
    if not is_administrator(user):
        return _failure('Cette opération est réservée aux administrateurs.')
    if mode == REPLACE and not replace_enabled():
        return _failure('Le remplacement des données est désactivé sur ce serveur.')
    path = staging.workbook_path(token)
    if not path.is_file():
        return _failure('Le fichier n’est plus disponible : importez-le de nouveau.')

    def progress(step, done, total):
        percent = STEP_PERCENT[step]
        if step == 'insertion' and total:
            percent += int(60 * done / total)
        staging.write_progress(token, step, percent)

    try:
        result = execute(path, mode, user, progress)
    except ImportRefused as error:
        audit.info('import_echoue utilisateur=%s mode=%s cause=%s', user_id, mode, error)
        return _failure(str(error), error.issues)
    finally:
        staging.discard(token)
    return {'status': 'DONE', 'mode': mode, 'added': result.added, 'erased': result.erased,
            'skipped_count': len(result.skipped), 'skipped': result.skipped[:MAX_SKIPPED],
            'backup_name': result.backup_name}
