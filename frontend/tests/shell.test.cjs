// Application shell: skip link target, translated labels, fr/en key parity.
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")

const root = path.join(__dirname, "..")
const read = (file) => fs.readFileSync(path.join(root, file), "utf8")
const fr = JSON.parse(read("locales/fr/translation.json"))
const en = JSON.parse(read("locales/en/translation.json"))

/** Flatten nested keys; i18next plural suffixes collapse onto their base key. */
function keys(object, prefix = "") {
  return Object.entries(object).flatMap(([key, value]) => {
    const name = prefix ? `${prefix}.${key}` : key
    return value && typeof value === "object" ? keys(value, name) : [name]
  })
}
const baseKey = (key) => key.replace(/_(zero|one|two|few|many|other)$/, "")
const has = (locale, key) => keys(locale).map(baseKey).includes(key)

test("fr and en define the same translation keys", () => {
  assert.deepEqual(keys(fr).sort(), keys(en).sort())
})

test("AppShell keeps the skip link and the main content target", () => {
  const shell = read("src/layouts/AppShell.tsx")
  assert.match(shell, /className="ops-skip"/)
  assert.match(shell, /MAIN_CONTENT_ID = "contenu-principal"/)
  assert.match(shell, /id=\{MAIN_CONTENT_ID\}/)
  assert.match(shell, /href=\{`#\$\{MAIN_CONTENT_ID\}`\}/)
})

test("Layout renders through AppShell", () => {
  const layout = read("src/components/Layout.tsx")
  assert.match(layout, /<AppShell\s/)
  assert.doesNotMatch(layout, /SidebarProvider/)
})

test("every shell and navigation key used in code exists in both locales", () => {
  const files = ["src/layouts/AppShell.tsx", "src/components/Layout.tsx", "src/components/Header.tsx", "src/components/AppSidebar.tsx"]
  const used = new Set()
  for (const file of files) {
    for (const [, key] of read(file).matchAll(/t\("((?:shell|nav|ui)\.[\w.]+)"/g)) used.add(key)
  }
  // Navigation entries are declared as `label: "<key>"` and resolved under nav.items.
  for (const [, key] of read("src/components/AppSidebar.tsx").matchAll(/label: "(\w+)"/g)) used.add(`nav.items.${key}`)
  for (const key of ["nav.items.dashboard", "nav.items.buySell"]) used.add(key)
  assert.ok(used.size > 20, `expected the shell to use many keys, found ${used.size}`)
  for (const key of used) {
    assert.ok(has(fr, key), `missing in fr: ${key}`)
    assert.ok(has(en, key), `missing in en: ${key}`)
  }
})

test("shell components carry no hard-coded French labels", () => {
  for (const file of ["src/components/Layout.tsx", "src/components/Header.tsx", "src/components/AppSidebar.tsx"]) {
    const source = read(file)
    for (const label of ["Aller au contenu", "Espace de gestion", "Se déconnecter", "Paramètres", "Tableau de bord", "Menu du compte"]) {
      assert.ok(!source.includes(label), `${file} still contains "${label}"`)
    }
  }
})
