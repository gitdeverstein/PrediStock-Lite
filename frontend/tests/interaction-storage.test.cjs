const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function fixture(saved, denied = false) {
  let value = saved;
  const storage = {
    getItem() { if (denied) throw Error('not available'); return value; },
    setItem(_key, next) { if (denied) throw Error('not available'); value = next; },
  };
  const source = fs.readFileSync(path.join(__dirname, '../src/components/suppliers/interaction-storage.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  new Function('exports', 'localStorage', code)(exports, storage);
  return exports;
}

test('an empty, malformed or unavailable store contains no invented interactions', () => {
  for (const saved of [null, '{broken', '{}', 'null']) assert.deepEqual(fixture(saved).readInteractions(), []);
  assert.deepEqual(fixture(null, true).readInteractions(), []);
  assert.equal(fixture(null, true).saveInteractions([]), false);
});

test('valid interactions survive persistence and malformed entries are ignored', () => {
  const item = { id: '1', supplierId: '2', type: 'call', date: '2026-11-15', note: 'Appel réel' };
  const store = fixture(null);
  assert.equal(store.saveInteractions([item]), true);
  assert.deepEqual(store.readInteractions(), [item]);
  const mixed = fixture(JSON.stringify([item, null, { ...item, type: 'unknown' }, { id: 'broken' }]));
  assert.deepEqual(mixed.readInteractions(), [item]);
});
