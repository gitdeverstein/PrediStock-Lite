/**
 * Neutralise l'injection de formules (CSV injection) : une cellule commençant par =, @, une
 * tabulation ou un retour chariot serait évaluée par Excel/LibreOffice. `+` et `-` ne sont
 * neutralisés que s'ils ne débutent pas un nombre (les quantités signées restent numériques).
 */
export function sanitizeCSVCell(value: string): string {
  if (/^[=@\t\r]/.test(value)) return `'${value}`;
  if (/^[+-]/.test(value) && !/^[+-]\d+([.,]\d+)?$/.test(value)) return `'${value}`;
  return value;
}

/**
 * Builds the CSV content (without BOM): a header row, then one row per object.
 * Every value is sanitized, quoted and has its inner quotes doubled.
 *
 * @param data - The array of objects to export.
 * @param headers - The column headers for the CSV.
 * @param keys - The keys to extract from each data object. Supports nested keys with dot notation.
 * @param separator - The CSV separator (default: ';').
 */
export function buildCSV<T extends Record<string, unknown>>(
  data: T[],
  headers: string[],
  keys: string[],
  separator: string = ';'
): string {
  const quote = (value: string) => `"${sanitizeCSVCell(value).replace(/"/g, '""')}"`;
  const csvRows: string[] = [headers.map(quote).join(separator)];

  for (const row of data) {
    const values = keys.map((key) => {
      // Handle nested keys like 'infos.name'
      const val = key.split('.').reduce<unknown>((obj, k) => obj !== null && typeof obj === 'object' ? (obj as Record<string, unknown>)[k] : undefined, row);
      return quote(val === null || val === undefined ? '' : String(val));
    });
    csvRows.push(values.join(separator));
  }

  return csvRows.join('\n');
}

/**
 * Exports data to a CSV file.
 *
 * @param data - The array of objects to export.
 * @param filename - The name of the file to save (including .csv extension).
 * @param headers - The column headers for the CSV.
 * @param keys - The keys to extract from each data object. Supports nested keys with dot notation.
 * @param separator - The CSV separator (default: ';').
 */
export function exportToCSV<T extends Record<string, unknown>>(
  data: T[],
  filename: string,
  headers: string[],
  keys: string[],
  separator: string = ';'
) {
  if (!data || data.length === 0) {
    throw new Error("Aucune donnée à exporter");
  }

  const csvContent = buildCSV(data, headers, keys, separator);
  // UTF-8 BOM: without it, Excel shows accented characters incorrectly.
  const blob = new Blob(['﻿', csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
