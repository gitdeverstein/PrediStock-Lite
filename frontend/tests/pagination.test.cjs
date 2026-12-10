const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function fixture(responses) {
  const source = fs.readFileSync(path.join(__dirname, '../src/lib/pagination.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const calls = [];
  const client = { get: async (url, options) => {
    calls.push({ url, signal: options.signal });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return { data: next };
  } };
  const exports = {};
  new Function('require', 'exports', code)(() => ({ __esModule: true, default: client, API_BASE_URL: 'https://inventory.test/api' }), exports);
  return { ...exports, calls };
}

test('collects all pages including products after the server limit of 100', async () => {
  const rows = Array.from({ length: 101 }, (_, id) => ({ id }));
  const f = fixture([{ results: rows.slice(0, 100), count: 101, next: '?page=2' }, { results: rows.slice(100), count: 101, next: null }]);
  const controller = new AbortController();
  assert.deepEqual(await f.fetchAllPages('catalogue/products/?page_size=100', controller.signal), rows);
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[1].url, 'https://inventory.test/api/catalogue/products/?page=2');
  assert.equal(f.calls[1].signal, controller.signal);
});

test('never exposes partial data when a later page fails or count is incomplete', async () => {
  const failed = fixture([{ results: [1], count: 2, next: '?page=2' }, new Error('network')]);
  await assert.rejects(failed.fetchAllPages('catalogue/products/'), /network/);
  const incomplete = fixture([{ results: [1], count: 2, next: null }]);
  await assert.rejects(incomplete.fetchAllPages('catalogue/products/'), /incomplet/);
});

test('rejects cross-origin and repeated pagination links', async () => {
  const foreign = fixture([{ results: [1], next: 'https://evil.test/api/products/?page=2' }]);
  await assert.rejects(foreign.fetchAllPages('catalogue/products/'), /non autorisé/);
  assert.equal(foreign.calls.length, 1);
  const loop = fixture([{ results: [1], next: '?page=2' }, { results: [2], next: '?page=2' }]);
  await assert.rejects(loop.fetchAllPages('catalogue/products/'), /lien répété/);
  assert.equal(loop.calls.length, 2);
});

test('honours cancellation and accepts an unpaginated array', async () => {
  const controller = new AbortController();
  controller.abort();
  const aborted = fixture([]);
  await assert.rejects(aborted.fetchAllPages('catalogue/products/', controller.signal), { name: 'AbortError' });
  assert.equal(aborted.calls.length, 0);
  const plain = fixture([[{ id: 1 }]]);
  assert.deepEqual(await plain.fetchAllPages('catalogue/produits-dv/'), [{ id: 1 }]);
});

test('normalizes decimal quantities returned as strings and rejects invalid values', () => {
  const f = fixture([]);
  assert.deepEqual(f.normalizeProduct({ current_stock: '0.00', stock_threshold: '25.50', id: 1 }), { current_stock: 0, stock_threshold: 25.5, id: 1 });
  assert.throws(() => f.normalizeProduct({ current_stock: null, stock_threshold: '2' }), /invalide/);
  assert.throws(() => f.normalizeProduct({ current_stock: ' ', stock_threshold: 2 }), /invalide/);
});
