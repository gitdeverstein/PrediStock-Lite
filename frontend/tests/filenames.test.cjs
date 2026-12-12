const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

// Mêmes cas que le serveur : les deux fonctions de nommage ne peuvent pas diverger.
const shared = require('../../backend/apps/core/filename_cases.json');

function load() {
  const source = fs.readFileSync(path.join(__dirname, '../src/lib/filenames.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const exports = {};
  new Function('require', 'exports', code)(name => { throw new Error(`Unexpected dependency: ${name}`); }, exports);
  return exports;
}

test('names follow the cases shared with the server', () => {
  const { reportFilename } = load();
  const [year, month, day] = shared.date.split('-').map(Number);
  for (const [title, ext, expected] of shared.cases) {
    assert.equal(reportFilename(title, ext, new Date(year, month - 1, day)), expected, JSON.stringify(title));
  }
});

test('the date is the local day of the user, padded, without a timestamp', () => {
  const { reportFilename, isoDay } = load();
  const lateEvening = new Date(2026, 0, 5, 23, 59);
  assert.equal(isoDay(lateEvening), '2026-01-05');
  assert.equal(reportFilename('Inventaire', 'csv', lateEvening), 'inventaire_05_01_2026.csv');
  assert.match(reportFilename('Inventaire', 'csv'), /^inventaire_\d{2}_\d{2}_\d{4}\.csv$/);
});
