const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const i18nStub = require('./i18n-stub.cjs');

function loadService(apiFetch) {
  const source = fs.readFileSync(path.join(__dirname, '../src/services/achatVenteService.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  new Function('require', 'exports', 'localStorage', code)(name => {
    if (name === '@/lib/api-client') return { apiFetch, API_BASE_URL: 'https://example.test/api' };
    if (name === 'i18next') return i18nStub;
    throw new Error(`Unexpected dependency: ${name}`);
  }, exports, { getItem: () => null });
  return exports;
}

test('combined search posts its term and keeps parents, variants and supplier details', async () => {
  const calls = [];
  const options = [
    { id: 1, name: 'Café', is_deriv: false, parent_id: null, supplier: 3, supplier_ids: [3, 4], price: 4.5, stock: 12 },
    { id: 9, name: 'Café moulu', is_deriv: true, parent_id: 1, supplier: 3, supplier_ids: [3, 4], price: 4.5, stock: 5 },
  ];
  const service = loadService(async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ success: true, data: options }), { status: 200 });
  });
  const controller = new AbortController();
  assert.deepEqual(await service.searchProduits('Café', controller.signal), options);
  assert.equal(calls[0].url, 'https://example.test/api/catalogue/products/');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), { chercher: 'Café' });
  assert.equal(calls[0].init.signal, controller.signal);
});

test('combined search rejects paginated or malformed responses instead of presenting an incomplete list', async () => {
  const service = loadService(async () => new Response(JSON.stringify({ success: true, data: { results: [] } }), { status: 200 }));
  await assert.rejects(service.searchProduits(''), /réponse invalide/);
});

test('combined search propagates cancellation', async () => {
  const controller = new AbortController();
  controller.abort();
  const service = loadService(async (_url, init) => { init.signal.throwIfAborted(); });
  await assert.rejects(service.searchProduits('', controller.signal), { name: 'AbortError' });
});
