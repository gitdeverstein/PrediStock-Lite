const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'src/lib/theme.ts'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const theme = {};
new Function('exports', code)(theme);

function memoryStorage(entries = {}, { blocked = false } = {}) {
  const values = new Map(Object.entries(entries));
  return {
    getItem(key) { if (blocked) throw new Error('blocked'); return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { if (blocked) throw new Error('blocked'); values.set(key, String(value)); },
    values,
  };
}

test('stored preference is validated, with the old darkMode flag as a fallback and system by default', () => {
  assert.equal(theme.readThemePreference(memoryStorage({ 'predistock:theme': 'dark' })), 'dark');
  assert.equal(theme.readThemePreference(memoryStorage({ 'predistock:theme': 'light' })), 'light');
  assert.equal(theme.readThemePreference(memoryStorage({ 'predistock:theme': 'neon' })), 'system');
  assert.equal(theme.readThemePreference(memoryStorage({ 'predistock-settings': '{"darkMode":true}' })), 'dark');
  assert.equal(theme.readThemePreference(memoryStorage({ 'predistock-settings': '{"darkMode":false}' })), 'system');
  assert.equal(theme.readThemePreference(memoryStorage({ 'predistock-settings': '{broken' })), 'system');
  assert.equal(
    theme.readThemePreference(memoryStorage({ 'predistock:theme': 'light', 'predistock-settings': '{"darkMode":true}' })),
    'light',
  );
  assert.equal(theme.readThemePreference(memoryStorage({}, { blocked: true })), 'system');
  assert.equal(theme.readThemePreference(null), 'system');
});

test('writing reports blocked storage instead of throwing', () => {
  const storage = memoryStorage();
  assert.equal(theme.writeThemePreference(storage, 'dark'), true);
  assert.equal(storage.values.get('predistock:theme'), 'dark');
  assert.equal(theme.writeThemePreference(memoryStorage({}, { blocked: true }), 'dark'), false);
  assert.equal(theme.writeThemePreference(null, 'dark'), false);
});

test('dark ships: every preference is offered, system follows the OS, and the off switch still forces light', () => {
  assert.equal(theme.DARK_THEME_ENABLED, true);
  assert.deepEqual(theme.availablePreferences(), ['light', 'dark', 'system']);
  assert.equal(theme.resolveTheme('system', true), 'dark');
  assert.equal(theme.resolveTheme('dark', false), 'dark');
  for (const preference of ['light', 'dark', 'system']) {
    for (const systemDark of [false, true]) assert.equal(theme.resolveTheme(preference, systemDark, false), 'light');
  }
  assert.deepEqual(theme.availablePreferences(false), ['light']);
  assert.deepEqual(theme.availablePreferences(true), ['light', 'dark', 'system']);
  assert.equal(theme.resolveTheme('system', true, true), 'dark');
  assert.equal(theme.resolveTheme('system', false, true), 'light');
  assert.equal(theme.resolveTheme('dark', false, true), 'dark');
  assert.equal(theme.resolveTheme('light', true, true), 'light');
});

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const inline = html.match(/<script>([\s\S]*?)<\/script>/)[1];

function runInline(script, storage, systemDark) {
  const attributes = {};
  const documentElement = { style: {}, setAttribute(name, value) { attributes[name] = value; } };
  const context = {
    localStorage: storage,
    document: { documentElement },
    window: { matchMedia: (query) => ({ matches: query === '(prefers-color-scheme: dark)' && systemDark }) },
    JSON,
  };
  vm.runInNewContext(script, context);
  return { theme: attributes['data-theme'], colorScheme: documentElement.style.colorScheme };
}

test('the anti-flash script in index.html runs before the bundle and agrees with lib/theme.ts', () => {
  assert.ok(html.indexOf('<script>') < html.indexOf('src="/src/main.tsx"'), 'inline script must come first');
  assert.match(inline, new RegExp(`var darkEnabled = ${theme.DARK_THEME_ENABLED};`));
  assert.ok(inline.includes(`"${theme.THEME_STORAGE_KEY}"`) && inline.includes(`"${theme.LEGACY_SETTINGS_KEY}"`));
  assert.ok(inline.includes(`"${theme.DARK_COLOR_SCHEME_QUERY}"`));

  const cases = [
    {}, { 'predistock:theme': 'dark' }, { 'predistock:theme': 'light' }, { 'predistock:theme': 'system' },
    { 'predistock:theme': 'neon' }, { 'predistock-settings': '{"darkMode":true}' }, { 'predistock-settings': '{broken' },
  ];
  for (const darkEnabled of [false, true]) {
    const script = inline.replace(/var darkEnabled = (?:true|false);/, `var darkEnabled = ${darkEnabled};`);
    for (const entries of cases) {
      for (const systemDark of [false, true]) {
        const expected = theme.resolveTheme(theme.readThemePreference(memoryStorage(entries)), systemDark, darkEnabled);
        const result = runInline(script, memoryStorage(entries), systemDark);
        assert.deepEqual(result, { theme: expected, colorScheme: expected }, JSON.stringify({ darkEnabled, entries, systemDark }));
      }
    }
    assert.deepEqual(runInline(script, memoryStorage({}, { blocked: true }), true), { theme: 'light', colorScheme: 'light' });
  }
});

/* ---- WCAG contrast of the token palettes ---- */

const css = fs.readFileSync(path.join(root, 'src/styles/tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const blocks = {};
for (const [, selector, body] of css.matchAll(/([^{}]+?)\s*\{([^{}]*)\}/g)) {
  blocks[selector.trim()] = Object.fromEntries([...body.matchAll(/--md-([a-z-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

function rgb(value) {
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16) / 255);
  const hsl = value.match(/^hsl\(([\d.]+) ([\d.]+)% ([\d.]+)%\)$/);
  if (!hsl) throw new Error(`unsupported colour ${value}`);
  const [h, s, l] = [Number(hsl[1]), hsl[2] / 100, hsl[3] / 100];
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}
const luminance = (value) => {
  const [r, g, b] = rgb(value).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

const TEXT = [
  ['on-surface', 'surface'], ['on-surface', 'surface-container-low'], ['on-surface', 'surface-container'],
  ['on-surface', 'surface-container-high'], ['on-surface', 'surface-container-highest'],
  ['on-surface-variant', 'surface'], ['on-surface-variant', 'surface-container-low'], ['on-surface-variant', 'surface-container'],
  ['on-primary', 'primary'], ['on-primary-container', 'primary-container'], ['on-error', 'error'],
  ['on-success', 'success'], ['on-warning', 'warning'], ['on-prediction', 'prediction'],
  ['on-error-container', 'error-container'], ['on-warning-container', 'warning-container'], ['on-success-container', 'success-container'],
  ['success', 'surface-container-low'], ['prediction', 'surface-container-low'], ['error', 'surface-container-low'],
  ['success', 'surface'], ['error', 'surface'],
  ['brand-ink', 'surface'], ['brand-ink', 'surface-container-low'], ['brand-ink', 'brand-ink-container'],
  ['nav-on-surface', 'nav-surface'], ['nav-label', 'nav-surface'], ['nav-on-active', 'nav-active'],
];
// Controls and focus indicators against what surrounds them (WCAG 1.4.11).
const NON_TEXT = [['primary', 'surface'], ['primary', 'surface-container-low'], ['focus-ring', 'surface'], ['nav-focus', 'nav-surface'],
  // Field and outlined-button borders must stay visible on every surface they sit on.
  ['outline', 'surface'], ['outline', 'surface-container-low'], ['outline', 'surface-container']];

test('every theme and accent keeps AA contrast: 4.5:1 for text, 3:1 for controls and focus', () => {
  const failures = [];
  for (const scheme of ['light', 'dark']) {
    for (const accent of ['teal', 'blue', 'green', 'purple', 'orange']) {
      const layers = [blocks[':root']];
      if (accent !== 'teal') layers.push(blocks[`.${accent}`]);
      if (scheme === 'dark') {
        layers.push(blocks['[data-theme="dark"]']);
        if (accent !== 'teal') layers.push(blocks[`[data-theme="dark"].${accent}`]);
      }
      assert.ok(layers.every(Boolean), `missing token block for ${scheme}/${accent}`);
      const tokens = Object.assign({}, ...layers);
      for (const [pairs, minimum] of [[TEXT, 4.5], [NON_TEXT, 3]]) {
        for (const [fg, bg] of pairs) {
          const ratio = contrast(tokens[fg], tokens[bg]);
          if (ratio < minimum) failures.push(`${scheme}/${accent} ${fg} on ${bg}: ${ratio.toFixed(2)} < ${minimum}`);
        }
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('accent picker swatches match each accent primary, in light and dark', () => {
  for (const accent of ['teal', 'blue', 'green', 'purple', 'orange']) {
    const light = accent === 'teal' ? blocks[':root'] : blocks[`.${accent}`];
    const dark = accent === 'teal' ? blocks['[data-theme="dark"]'] : blocks[`[data-theme="dark"].${accent}`];
    assert.equal(blocks[':root'][`swatch-${accent}`], light.primary, `light swatch ${accent}`);
    assert.equal(blocks['[data-theme="dark"]'][`swatch-${accent}`], dark.primary, `dark swatch ${accent}`);
  }
});
