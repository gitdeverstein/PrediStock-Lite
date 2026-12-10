const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function fixture(initial, denied = false) {
  let value = initial;
  const handlers = new Map();
  const localStorage = {
    getItem() { if (denied) throw new Error('disabled'); return value; },
    setItem(key, next) { if (denied) throw new Error('disabled'); value = next; },
  };
  const window = {
    addEventListener(name, fn) { handlers.set(name, fn); },
    removeEventListener(name) { handlers.delete(name); },
  };
  const source = fs.readFileSync(path.join(__dirname, '../src/lib/settings-store.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  new Function('exports', 'localStorage', 'window', code)(exports, localStorage, window);
  return { store: exports, handlers, readStored: () => value, external(valueNext) { value = valueNext; handlers.get('storage')?.({ key: 'predistock-settings' }); } };
}

test('invalid or unavailable preferences never prevent the application from starting', () => {
  for (const initial of ['{broken', 'null', '[]', '{"themeColor":"bad value","darkMode":true}']) {
    const { store } = fixture(initial);
    assert.equal(store.getSettings().themeColor, 'teal');
    assert.equal('darkMode' in store.getSettings(), false);
  }
  const { store } = fixture(null, true);
  assert.equal(store.getSettings().themeColor, 'teal');
  assert.equal(store.updateSettings({ themeColor: 'green' }), false);
  assert.equal(store.getSettings().themeColor, 'green');
});

test('saved theme is shared between subscribers and changes from another tab', () => {
  const { store, handlers, external, readStored } = fixture(null);
  let notifications = 0;
  const unsubscribe = store.subscribeSettings(() => notifications++);
  assert.equal(store.updateSettings({ themeColor: 'purple' }), true);
  assert.equal(JSON.parse(readStored()).themeColor, 'purple');
  assert.equal(store.getSettings().themeColor, 'purple');
  external('{"themeColor":"orange"}');
  assert.equal(store.getSettings().themeColor, 'orange');
  assert.equal(notifications, 2);
  unsubscribe();
  assert.equal(handlers.has('storage'), false);
});

test('the former blue default moves to teal once, a later explicit blue is kept', () => {
  const legacy = fixture('{"themeColor":"blue","darkMode":true}');
  assert.equal(legacy.store.getSettings().themeColor, 'teal');
  for (const color of ['green', 'purple', 'orange']) {
    assert.equal(fixture(`{"themeColor":"${color}"}`).store.getSettings().themeColor, color);
  }

  const { store, readStored } = fixture('{"themeColor":"blue"}');
  assert.equal(store.updateSettings({ themeColor: 'blue' }), true);
  const saved = JSON.parse(readStored());
  assert.equal(saved.themeColor, 'blue');
  assert.equal(saved.schemaVersion, 2);
  assert.equal('darkMode' in saved, false);
  assert.equal(fixture(readStored()).store.getSettings().themeColor, 'blue');
});
