const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const i18nStub = require('./i18n-stub.cjs');

function load(relative, dependencies) {
  const source = fs.readFileSync(path.join(__dirname, '..', relative), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const exports = {};
  new Function('require', 'exports', code)(name => name === 'i18next' ? i18nStub : dependencies(name), exports);
  return exports;
}
const format = load('src/components/achat-vente/format.ts', () => { throw new Error('unexpected import'); });
const chatFormat = load('src/lib/chat-format.ts', name => {
  if (name.endsWith('achat-vente/format')) return format;
  throw new Error(`unexpected import ${name}`);
});
const service = load('src/services/chatbotService.ts', () => ({ default: {} }));

const NBSP = ' ';

test('a facts reply keeps its table, link, suggestions and source', () => {
  const reply = service.parseChatReply({
    user_friendly_response: 'Voici les stocks :\n\n• **Produit** : Riz',
    kind: 'facts', source: 'PrediStock', as_of: '2026-12-11T10:00:00Z',
    columns: ['Produit', 'Stock actuel'], column_keys: ['product', 'stock'], rows: [['Riz', 12]],
    truncated: true, empty_reason: null, link: '/stock',
    suggestions: [{ label: 'Et les ventes ?', message: 'Et les ventes ?' }], choices: [],
  });
  assert.equal(reply.kind, 'facts');
  assert.deepEqual(reply.rows, [['Riz', 12]]);
  assert.deepEqual(reply.columnKeys, ['product', 'stock']);
  assert.equal(reply.truncated, true);
  assert.equal(reply.link, '/stock');
  assert.equal(reply.suggestions[0].message, 'Et les ventes ?');
});

test('a reply from the old engine, or a malformed one, degrades to plain text', () => {
  assert.equal(service.parseChatReply({ recommendation: {} }), null);
  assert.equal(service.parseChatReply(null), null);
  const minimal = service.parseChatReply({ user_friendly_response: 'Bonjour' });
  assert.equal(minimal.kind, 'facts');
  assert.deepEqual([minimal.rows, minimal.suggestions, minimal.choices], [[], [], []]);
  // Keys that do not match the columns are dropped rather than misaligning the table.
  const skewed = service.parseChatReply({ user_friendly_response: 'x', columns: ['A', 'B'], column_keys: ['a'], rows: [[1, 2]] });
  assert.deepEqual(skewed.columnKeys, ['', '']);
  // Entries without a label and a message cannot become buttons.
  const options = service.parseChatReply({ user_friendly_response: 'x', choices: [{ label: 'A' }, { label: 'B', message: 'b' }, 7] });
  assert.deepEqual(options.choices, [{ label: 'B', message: 'b' }]);
});

test('only links inside the application are followed', () => {
  const link = value => service.parseChatReply({ user_friendly_response: 'x', link: value }).link;
  assert.equal(link('/product/3'), '/product/3');
  assert.equal(link('//evil.example/x'), null);
  assert.equal(link('https://evil.example'), null);
  assert.equal(link('javascript:alert(1)'), null);
});

test('the table replaces the bulleted rows, and nothing else is cut', () => {
  const text = 'Voici les stocks :\n\n• **Produit** : Riz\n• **Produit** : Huile\n… et 3 autre(s) ligne(s).';
  assert.deepEqual(chatFormat.splitReplyText(text), { head: 'Voici les stocks :', hadBullets: true });
  // A closed answer (verdict, empty result) has no bullets and is shown whole.
  assert.deepEqual(chatFormat.splitReplyText('Oui, le stock suffit.'), { head: 'Oui, le stock suffit.', hadBullets: false });
});

test('cells are formatted from their column key, not guessed from the value', () => {
  const cell = chatFormat.formatChatCell;
  assert.equal(cell('stock', 1234), `1${NBSP}234`);
  assert.equal(cell('price', '1500.00'), `1${NBSP}500`);
  assert.equal(cell('gap', '-3.50'), '-3,5');
  assert.equal(cell('product', '12'), '12');
  assert.equal(cell('product', null), '—');
  assert.equal(cell('rupture_date', null), '—');
  // A date without time is read as a local day: no shift to the previous day.
  assert.match(cell('rupture_date', '2026-12-01'), /^01 déc\.? 2026$/);
  assert.equal(cell('rupture_date', 'pas une date'), '—');
  assert.equal(chatFormat.isNumericColumn('line_amount'), true);
  assert.equal(chatFormat.isNumericColumn('product'), false);
});
