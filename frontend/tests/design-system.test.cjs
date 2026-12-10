const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const src = path.join(__dirname, '../src');
const cache = new Map();

/** Loads a TS/TSX module from src/, resolving the `@/` alias, without a DOM. */
function load(file) {
  const full = path.join(src, file);
  if (cache.has(full)) return cache.get(full);
  const output = ts.transpileModule(fs.readFileSync(full, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  cache.set(full, module.exports);
  const localRequire = (id) => {
    if (!id.startsWith('@/')) return require(id);
    const base = id.slice(2);
    const candidate = ['.ts', '.tsx'].map((ext) => base + ext).find((name) => fs.existsSync(path.join(src, name)));
    return load(candidate);
  };
  new Function('exports', 'require', 'module', output)(module.exports, localRequire, module);
  cache.set(full, module.exports);
  return module.exports;
}

const ds = load('lib/design-system.ts');

test('roving focus wraps with the arrows and jumps with Home/End, other keys pass through', () => {
  assert.equal(ds.rovingIndex('ArrowRight', 2, 3), 0);
  assert.equal(ds.rovingIndex('ArrowDown', 0, 3), 1);
  assert.equal(ds.rovingIndex('ArrowLeft', 0, 3), 2);
  assert.equal(ds.rovingIndex('ArrowUp', 2, 3), 1);
  assert.equal(ds.rovingIndex('Home', 2, 3), 0);
  assert.equal(ds.rovingIndex('End', 0, 3), 2);
  assert.equal(ds.rovingIndex('Tab', 1, 3), null);
  assert.equal(ds.rovingIndex('ArrowRight', 0, 0), null);
  assert.equal(ds.isActivationKey('Enter'), true);
  assert.equal(ds.isActivationKey(' '), true);
  assert.equal(ds.isActivationKey('Escape'), false);
});

test('card levels keep the default card on surface-container-low and step around it', () => {
  assert.equal(ds.CARD_LEVELS.default, ds.SURFACE_LEVELS.low);
  assert.equal(ds.CARD_LEVELS.low, ds.SURFACE_LEVELS.lowest);
  assert.equal(ds.CARD_LEVELS.high, ds.SURFACE_LEVELS.high);
  assert.equal(ds.CARD_LEVELS.highest, ds.SURFACE_LEVELS.highest);
  for (const classes of Object.values(ds.SURFACE_LEVELS)) assert.match(classes, /\btext-on-surface\b/);
});

test('shadcn button variants are aliases of the Material 3 roles', () => {
  const { buttonVariants } = load('components/ui/button-variants.ts');
  const pairs = [['default', 'filled'], ['secondary', 'tonal'], ['outline', 'outlined'], ['ghost', 'text']];
  for (const [legacy, role] of pairs) {
    assert.equal(buttonVariants({ variant: legacy }), buttonVariants({ variant: role }), legacy);
  }
  assert.equal(buttonVariants(), buttonVariants({ variant: 'filled' }));
  for (const variant of ['filled', 'tonal', 'outlined', 'text', 'destructive']) {
    assert.match(buttonVariants({ variant }), /hover:before:opacity-\[0\.08\]/, `${variant} has a state layer`);
  }
  assert.doesNotMatch(buttonVariants({ variant: 'link' }), /before:/);
  // Callers still override colours through className: Button merges with cn(), as before.
  const { cn } = load('lib/utils.ts');
  const merged = cn(buttonVariants({ variant: 'outline', className: 'bg-bouton' }));
  assert.match(merged, /\bbg-bouton\b/);
  assert.doesNotMatch(merged, /\bbg-transparent\b/);
});

test('cards carry no shadow: elevation is kept for popovers and dialogs', () => {
  const card = fs.readFileSync(path.join(src, 'components/ui/card.tsx'), 'utf8');
  assert.doesNotMatch(card, /shadow-(sm|md|lg|soft)/);
});

test('new component labels exist in French and English', () => {
  const keys = ['ui.searchBar.clear', 'ui.theme.label', 'ui.theme.light', 'ui.theme.dark', 'ui.theme.system'];
  for (const lang of ['fr', 'en']) {
    const messages = JSON.parse(fs.readFileSync(path.join(__dirname, `../locales/${lang}/translation.json`), 'utf8'));
    for (const key of keys) {
      const value = key.split('.').reduce((node, part) => node?.[part], messages);
      assert.equal(typeof value, 'string', `${lang}: ${key}`);
    }
  }
});

test('the floating button hides while scrolling down and returns on scroll up', () => {
  const { nextHidden, SCROLL_REVEAL_TOP } = load('lib/scroll-direction.ts');
  assert.equal(nextHidden(200, 400, false), true, 'down: hide');
  assert.equal(nextHidden(400, 300, true), false, 'up: show');
  assert.equal(nextHidden(400, 403, true), true, 'jitter keeps the state');
  assert.equal(nextHidden(400, 403, false), false, 'jitter keeps the state');
  assert.equal(nextHidden(10, SCROLL_REVEAL_TOP, true), false, 'near the top it always shows');
});
