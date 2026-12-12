// Nom des fichiers téléchargés : `nom_du_rapport_JJ_MM_AAAA.ext`.
// Même règle que `backend/apps/core/filenames.py`, vérifiée avec les mêmes cas (`filename_cases.json`).

const MAX_STEM = 48;
const FALLBACK = 'rapport';

const pad = (value: number) => String(value).padStart(2, '0');

/** Jour local de l'utilisateur, au format `AAAA-MM-JJ` attendu par le serveur. */
export function isoDay(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Nom d'un fichier généré dans le navigateur, à partir du titre affiché à l'écran. */
export function reportFilename(title: string, ext: 'pdf' | 'csv', date: Date = new Date()): string {
  const stem = title
    .trim()
    .replace(/\.(pdf|csv)$/i, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, MAX_STEM)
    .replace(/_+$/, '');
  const [year, month, day] = isoDay(date).split('-');
  return `${stem || FALLBACK}_${day}_${month}_${year}.${ext}`;
}
