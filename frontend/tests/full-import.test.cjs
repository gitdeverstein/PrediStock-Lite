// Import complet : calculs des boîtes de dialogue et clés de traduction attendues par le serveur.
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const ts = require("typescript")

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8")
const load = (file) => {
  const { outputText } = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  const module_ = { exports: {} }
  new Function("exports", "module", "require", outputText)(module_.exports, module_, require)
  return module_.exports
}
const lib = load("src/lib/full-import.ts")
const locales = ["fr", "en"].map((lang) => JSON.parse(read(`locales/${lang}/translation.json`)).settingsPage.data)
const backend = (file) => read(`../backend/apps/dataimport/${file}`)

test("totals and rows ignore empty counts", () => {
  assert.equal(lib.totalCount({ a: 2, b: 0, c: 3 }), 5)
  assert.equal(lib.totalCount(undefined), 0)
  assert.deepEqual(lib.countRows({ a: 2, b: 0, c: 3 }), [["a", 2], ["c", 3]])
  assert.deepEqual(lib.countRows({ a: 2, c: 3 }, true), [["c", 3], ["a", 2]])
})

test("issues are grouped by sheet in order of appearance", () => {
  const issue = (sheet, row) => ({ sheet, row, column: null, message: "x" })
  const groups = lib.groupIssues([issue("Produits", 2), issue("Ventes", 3), issue("Produits", 5)])
  assert.deepEqual(groups.map(([sheet, list]) => [sheet, list.map((item) => item.row)]), [["Produits", [2, 5]], ["Ventes", [3]]])
})

test("unknown error codes get the generic message", () => {
  assert.equal(lib.importErrorKey("import_running"), "settingsPage.data.errors.import_running")
  assert.equal(lib.importErrorKey("autre_chose"), "settingsPage.data.errors.unknown")
  assert.equal(lib.importErrorKey(null), "settingsPage.data.errors.unknown")
})

test("every server error code, sheet and erased model has a label in both languages", () => {
  const codes = [...backend("views.py").split("ERRORS = {")[1].split("\n}")[0].matchAll(/^ {4}'(\w+)':/gm)].map((match) => match[1])
  assert.ok(codes.length >= 9)
  const sheets = [...backend("planning.py").split("LABELS = {")[1].split("\n}")[0].matchAll(/'(\w+)': '/g)].map((match) => match[1])
  assert.equal(sheets.length, 15)
  const erasedCount = [...backend("erasure.py").split("return [")[1].split("\n    ]")[0].matchAll(/^ {8}\(/gm)].length
  for (const data of locales) {
    for (const code of codes) assert.equal(typeof data.errors[code], "string", code)
    for (const sheet of sheets) assert.equal(typeof data.counts.added[sheet], "string", sheet)
    assert.equal(Object.keys(data.counts.erased).length, erasedCount)
    for (const step of ["waiting", "validation", "sauvegarde", "suppression", "insertion"]) assert.equal(typeof data.writing.steps[step], "string")
  }
  assert.equal(lib.countKey("catalogue.product"), "catalogue_product")
})

test("the confirmation word matches the server", () => {
  assert.ok(backend("views.py").includes(`CONFIRMATION = '${lib.CONFIRMATION_WORD}'`))
})
