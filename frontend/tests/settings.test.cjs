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
    assert.equal(store.getSettings().themeColor, 'blue');
    assert.equal(store.getSettings().darkMode, false);
  }
  const { store } = fixture(null, true);
  assert.equal(store.getSettings().themeColor, 'blue');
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
