const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const src = path.join(__dirname, '../src');
const read = (file) => fs.readFileSync(path.join(src, file), 'utf8');

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(css|tsx?|jsx?)$/.test(entry.name) ? [full] : [];
  });
}

test('colour variables hold full colours: no HSL triplet reads remain', () => {
  const offenders = sourceFiles(src).filter((file) => /hsla?\(var\(--/.test(fs.readFileSync(file, 'utf8')));
  assert.deepEqual(offenders.map((file) => path.relative(src, file)), []);
});

test('tokens define the Material 3 roles, radii and motion used by the design system', () => {
  const tokens = read('styles/tokens.css');
  const required = [
    'surface', 'surface-container-low', 'surface-container', 'surface-container-high', 'surface-container-highest',
    'primary', 'on-primary', 'primary-container', 'on-primary-container', 'on-surface', 'on-surface-variant',
    'outline', 'outline-variant', 'radius-sm', 'radius-md', 'radius-lg', 'radius-xl', 'radius-full',
    'ease-standard', 'ease-emphasized', 'duration-short', 'duration-medium', 'duration-long',
  ];
  const missing = required.filter((name) => !new RegExp(`--md-${name}:`).test(tokens));
  assert.deepEqual(missing, []);
  assert.match(read('index.css'), /@import "\.\/styles\/tokens\.css";\s*@import "\.\/styles\/typography\.css";/);
});

test('the root compatibility layer maps the shadcn variables onto the tokens, with no local override', () => {
  const rootBlock = read('index.css').match(/:root \{[^}]*\}/)[0];
  for (const [legacy, token] of [['background', 'surface'], ['card', 'surface-container-low'],
    ['popover', 'surface-container-low'], ['muted', 'surface-container'], ['border', 'outline-variant'],
    ['input', 'outline'], ['primary', 'primary'], ['ring', 'focus-ring'], ['destructive', 'error'],
    ['sidebar-background', 'nav-surface']]) {
    assert.match(rootBlock, new RegExp(`--${legacy}: var\\(--md-${token}\\);`), legacy);
  }
  // The shell used to redefine the palette locally, which would hide the dark theme and the accents.
  assert.doesNotMatch(read('operations.css'), /\.ops-shell[^{]*\{[^}]*--(background|primary|sidebar-background):/);
  assert.match(read('index.css'), /@custom-variant dark \(&:where\(\[data-theme="dark"\], \[data-theme="dark"\] \*\)\);/);
});

test('cn keeps a type-scale size next to a text colour, but merges two sizes', () => {
  const source = read('lib/utils.ts');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exported = {};
  new Function('exports', 'require', code)(exported, require);
  const { cn } = exported;
  assert.equal(cn('text-title', 'text-primary'), 'text-title text-primary');
  assert.equal(cn('text-sm', 'text-body-sm'), 'text-body-sm');
  assert.equal(cn('text-display', 'md:text-headline'), 'text-display md:text-headline');
});
