const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/lib/inventory-status.ts'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const exported = {};
new Function('exports', code)(exported);
const { inventoryStatus } = exported;

test('inventory labels retain the existing rupture and threshold boundaries', () => {
  assert.equal(inventoryStatus(0, 0), 'Rupture');
  assert.equal(inventoryStatus(0, 40), 'Rupture');
  assert.equal(inventoryStatus(10, 40), 'Critique');
  assert.equal(inventoryStatus(10.01, 40), 'Stock faible');
  assert.equal(inventoryStatus(20, 40), 'Stock faible');
  assert.equal(inventoryStatus(20.01, 40), 'En stock');
  assert.equal(inventoryStatus(3, 0), 'En stock');
});