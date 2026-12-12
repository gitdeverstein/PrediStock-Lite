"""Écriture du classeur et de ses variantes invalides, à contenu et octets reproductibles."""
import copy
import io
import re
import zipfile
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter

from ..format import README_ROWS, README_SHEET, SHEETS

FIXED_STAMP = '2000-01-01T00:00:00Z'


def write_workbook(path, rows, *, columns=None):
    """Écrit `LISEZMOI` puis une feuille par entrée de `rows`. `columns` remplace les colonnes de certaines feuilles."""
    book = Workbook()
    readme = book.active
    readme.title = README_SHEET
    for values in README_ROWS:
        readme.append(list(values))
    readme['A1'].font = Font(bold=True)
    readme.column_dimensions['A'].width = 100
    for name in SHEETS:
        if name not in rows:
            continue
        headers = (columns or {}).get(name, SHEETS[name])
        sheet = book.create_sheet(name)
        sheet.append(list(headers))
        for cell in sheet[1]:
            cell.font = Font(bold=True)
        sheet.freeze_panes = 'A2'
        for index, header in enumerate(headers, start=1):
            sheet.column_dimensions[get_column_letter(index)].width = max(14, len(header) + 2)
        for row in rows[name]:
            sheet.append([row.get(header) for header in headers])
    buffer = io.BytesIO()
    book.save(buffer)
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(_stable(buffer.getvalue()))


def _stable(data):
    """Fige les dates internes de l'archive : deux générations identiques donnent les mêmes octets."""
    output = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as source, zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as target:
        for info in source.infolist():
            content = source.read(info.filename)
            if info.filename == 'docProps/core.xml':
                content = re.sub(rb'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z', FIXED_STAMP.encode(), content)
            entry = zipfile.ZipInfo(info.filename, date_time=(1980, 1, 1, 0, 0, 0))
            entry.compress_type = zipfile.ZIP_DEFLATED
            target.writestr(entry, content)
    return output.getvalue()


def write_invalid_files(folder, rows):
    """Une erreur par fichier, à partir d'un jeu valide. Renvoie les noms des fichiers écrits."""
    folder = Path(folder)

    def broken(name, change, columns=None):
        data = copy.deepcopy(rows)
        change(data)
        write_workbook(folder / name, data, columns=columns)

    def middle(data, sheet):
        return data[sheet][len(data[sheet]) // 2]

    broken('feuille_manquante.xlsx', lambda d: d.pop('Produits'))
    broken('colonne_manquante.xlsx', lambda d: None,
           columns={'Produits': tuple(c for c in SHEETS['Produits'] if c != 'sku')})
    broken('type_inconnu.xlsx', lambda d: middle(d, 'Mouvements').update(type='TELEPORT'))
    broken('quantite_negative.xlsx', lambda d: middle(d, 'Lignes_vente').update(quantite=-5))
    broken('date_illisible.xlsx', lambda d: middle(d, 'Ventes').update(date='le 32 du mois'))
    broken('doublon.xlsx', lambda d: d['Produits'].append(dict(d['Produits'][0])))
    broken('erreur_au_milieu.xlsx', lambda d: middle(d, 'Lignes_vente').update(produit='SKU-INCONNU'))
    (folder / 'pas_un_excel.xlsx').write_bytes('Ceci est un fichier texte, pas un classeur.\n'.encode())
    return sorted(path.name for path in folder.glob('*.xlsx'))
