"""Génère le jeu de données de test : `python scripts/generate_test_data.py [--size small|normal|large]`.

Produit `test-data/predistock_donnees_completes.xlsx` et les fichiers de `test-data/invalides/`.
Données entièrement fictives ; la même graine et la même date donnent le même fichier.
N'a besoin ni de la base ni de la configuration Django.
"""
import argparse
import sys
from datetime import date
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))

from apps.dataimport.sample.simulation import SIZES, Simulation  # noqa: E402
from apps.dataimport.sample.writer import write_invalid_files, write_workbook  # noqa: E402

DEFAULT_DATE = date(2026, 12, 12)
DEFAULT_SEED = 1234
FILE_NAME = 'predistock_donnees_completes.xlsx'


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--size', choices=sorted(SIZES), default='normal')
    parser.add_argument('--date', type=date.fromisoformat, default=DEFAULT_DATE,
                        help='date de référence AAAA-MM-JJ ; l’historique s’arrête la veille')
    parser.add_argument('--seed', type=int, default=DEFAULT_SEED)
    parser.add_argument('--output-dir', type=Path, default=BACKEND.parent / 'test-data')
    parser.add_argument('--no-invalid', action='store_true', help='ne pas régénérer les fichiers invalides')
    options = parser.parse_args(argv)

    rows = Simulation(options.size, options.date, options.seed).run()
    target = options.output_dir / FILE_NAME
    write_workbook(target, rows)
    print(f'{target} ({target.stat().st_size // 1024} Ko)')
    for name, values in rows.items():
        print(f'  {name}: {len(values)}')
    if not options.no_invalid:
        small = Simulation('small', options.date, options.seed).run()
        names = write_invalid_files(options.output_dir / 'invalides', small)
        print(f'Fichiers invalides : {", ".join(names)}')


if __name__ == '__main__':
    main()
