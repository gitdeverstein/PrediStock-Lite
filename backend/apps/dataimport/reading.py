"""Lecture sûre du classeur : type de fichier, taille, feuilles et colonnes attendues. N'écrit rien."""
import zipfile
from dataclasses import asdict, dataclass
from pathlib import Path


from .format import FORMAT_MARKER, FORMAT_VERSION, README_SHEET, SHEETS

MAX_FILE_BYTES = 10 * 1024 * 1024
MAX_EXPANDED_BYTES = 100 * 1024 * 1024
MAX_MEMBERS = 1000
MAX_ROWS = 100_000


@dataclass(frozen=True)
class Issue:
    """Une erreur du rapport : où (feuille, ligne, colonne) et quoi."""
    sheet: str
    row: int | None
    column: str
    message: str

    def as_dict(self):
        return asdict(self)

    def __str__(self):
        where = [self.sheet or 'Fichier']
        if self.row:
            where.append(f'ligne {self.row}')
        if self.column:
            where.append(f'colonne « {self.column} »')
        return f'{", ".join(where)} : {self.message}'


def _file_issue(message):
    return [Issue('', None, '', message)]


def _check_container(path):
    if not path.is_file():
        return 'Fichier introuvable.'
    if path.stat().st_size > MAX_FILE_BYTES:
        return f'Le fichier dépasse {MAX_FILE_BYTES // (1024 * 1024)} Mo.'
    try:
        with zipfile.ZipFile(path) as archive:
            members = archive.infolist()
    except (zipfile.BadZipFile, OSError):
        return 'Ce fichier n’est pas un classeur Excel (.xlsx).'
    if len(members) > MAX_MEMBERS or sum(member.file_size for member in members) > MAX_EXPANDED_BYTES:
        return 'Le classeur décompressé dépasse la limite autorisée.'
    return None


def _blank(value):
    return value is None or (isinstance(value, str) and not value.strip())


def read_workbook(path):
    """Renvoie (feuilles, erreurs). `feuilles` : nom -> [(numéro de ligne, {colonne: valeur})]."""
    path = Path(path)
    problem = _check_container(path)
    if problem:
        return {}, _file_issue(problem)
    from openpyxl import load_workbook  # lourd : chargé au premier import de fichier
    try:
        book = load_workbook(path, read_only=True, data_only=True)
    except Exception:  # archive valide mais contenu illisible pour openpyxl
        return {}, _file_issue('Ce fichier n’est pas un classeur Excel (.xlsx) lisible.')
    try:
        return _read_sheets(book)
    except Exception:
        return {}, _file_issue('Le classeur est endommagé et n’a pas pu être lu.')
    finally:
        book.close()


def _read_sheets(book):
    header = []
    if README_SHEET in book.sheetnames:
        header = [row for _, row in zip(range(2), book[README_SHEET].iter_rows(values_only=True))]
    if len(header) < 2 or header[0][0] != FORMAT_MARKER:
        return {}, _file_issue('Ce classeur n’est pas un classeur d’import complet PrediStock '
                               f'(feuille {README_SHEET} absente ou différente).')
    if header[1][1] != FORMAT_VERSION:
        return {}, _file_issue(f'Version de format non prise en charge : {header[1][1]}.')

    sheets, issues = {}, []
    for name, columns in SHEETS.items():
        if name not in book.sheetnames:
            issues.append(Issue(name, None, '', 'Feuille manquante.'))
            continue
        iterator = book[name].iter_rows(values_only=True)
        titles = [str(value).strip().lower() if value is not None else '' for value in next(iterator, ())]
        missing = [column for column in columns if column not in titles]
        if missing:
            issues.extend(Issue(name, 1, column, 'Colonne manquante.') for column in missing)
            continue
        positions = {column: titles.index(column) for column in columns}
        rows = []
        for number, values in enumerate(iterator, start=2):
            if all(_blank(value) for value in values):
                continue
            if len(rows) >= MAX_ROWS:
                issues.append(Issue(name, number, '', f'Plus de {MAX_ROWS} lignes.'))
                break
            rows.append((number, {column: values[i] if i < len(values) else None for column, i in positions.items()}))
        sheets[name] = rows
    return sheets, issues
