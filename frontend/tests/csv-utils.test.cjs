const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/utils/csvUtils.ts'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const exported = {};
new Function('exports', code)(exported);
const { buildCSV, sanitizeCSVCell } = exported;

test('formula-like cells are neutralised, signed numbers are kept', () => {
  for (const value of ['=HYPERLINK("http://x")', '@SUM(A1)', '+cmd', '-2+3', '\tTAB', '\rCR']) {
    assert.equal(sanitizeCSVCell(value), `'${value}`, value);
  }
  for (const value of ['-35', '+125', '-5.000', '12,5', 'Riz 5kg', '', 'Création — Supplier']) {
    assert.equal(sanitizeCSVCell(value), value, value);
  }
});

test('buildCSV quotes values, doubles inner quotes and reads nested keys', () => {
  const csv = buildCSV(
    [
      { date: '2026-12-10 03:40', action: 'Création — Supplier', details: 'Le "grand" fournisseur', user: { name: '=cmd' } },
      { date: '2026-12-10 03:41', action: 'Entrée de produit', details: null, user: null },
    ],
    ['Date', 'Action', 'Détails', 'Auteur'],
    ['date', 'action', 'details', 'user.name'],
  );
  assert.equal(csv, [
    '"Date";"Action";"Détails";"Auteur"',
    '"2026-12-10 03:40";"Création — Supplier";"Le ""grand"" fournisseur";"\'=cmd"',
    '"2026-12-10 03:41";"Entrée de produit";"";""',
  ].join('\n'));
});
