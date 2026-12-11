// useFormDraft : sauvegarde différée, reprise, expiration, purge, champs sensibles, isolement par utilisateur.
// Le hook est exécuté par un mini moteur de hooks (useState, useRef, useEffect, useCallback) : pas de DOM nécessaire.
const { test, mock } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const ts = require("typescript")

const NOW = Date.UTC(2026, 11, 11, 12, 0, 0)

function memoryStorage() {
  const data = new Map()
  return {
    get length() { return data.size },
    key: index => [...data.keys()][index] ?? null,
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)) },
    removeItem: key => { data.delete(key) },
    keys: () => [...data.keys()],
  }
}

const same = (a, b) => a.length === b.length && a.every((value, index) => Object.is(value, b[index]))

/** Exécute un hook comme React : rendu, effets après rendu, nouveau rendu si un état change. */
function mountHook(hook, initialProps, react) {
  const slots = []
  let cursor = 0, props = initialProps, rendering = false, pending = false, result, queue = []
  react.current = {
    useState(initial) {
      const index = cursor++
      if (!(index in slots)) slots[index] = { value: typeof initial === "function" ? initial() : initial }
      const slot = slots[index]
      return [slot.value, next => {
        const value = typeof next === "function" ? next(slot.value) : next
        if (Object.is(value, slot.value)) return
        slot.value = value
        schedule()
      }]
    },
    useRef(initial) {
      const index = cursor++
      if (!(index in slots)) slots[index] = { current: initial }
      return slots[index]
    },
    useCallback(fn, deps) {
      const index = cursor++
      if (slots[index] && same(slots[index].deps, deps)) return slots[index].fn
      slots[index] = { fn, deps }
      return fn
    },
    useEffect(effect, deps) {
      const index = cursor++
      const previous = slots[index]
      if (previous && deps && same(previous.deps, deps)) return
      queue.push(() => {
        previous?.cleanup?.()
        const cleanup = effect()
        slots[index] = { deps, cleanup: typeof cleanup === "function" ? cleanup : undefined }
      })
    },
  }
  function render() {
    let rounds = 0
    do {
      pending = false
      rendering = true
      cursor = 0
      queue = []
      result = hook(props)
      queue.forEach(run => run())
      rendering = false
      if (++rounds > 25) throw new Error("render loop")
    } while (pending)
  }
  function schedule() { if (rendering) pending = true; else render() }
  render()
  return {
    get result() { return result },
    rerender(next) { props = { ...props, ...next }; render() },
    unmount() { slots.forEach(slot => slot?.cleanup?.()) },
  }
}

function loadHook() {
  const react = { current: null }
  const auth = { user: { id: 1 } }
  const source = fs.readFileSync(path.join(__dirname, "../src/hooks/useFormDraft.ts"), "utf8")
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText
  const exports = {}
  const reactProxy = new Proxy({}, { get: (_, name) => (...args) => react.current[name](...args) })
  new Function("require", "exports", code)(name => {
    if (name === "react") return reactProxy
    if (name === "@/contexts/auth-context") return { useAuth: () => ({ user: auth.user }) }
    throw new Error(`unexpected import ${name}`)
  }, exports)
  return { ...exports, react, auth }
}

function setup(t) {
  global.localStorage = memoryStorage()
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW })
  t.after(() => { mock.timers.reset(); delete global.localStorage })
  return loadHook()
}

const isNote = value => typeof value === "object" && value !== null && typeof value.note === "string"
function draftHook(lib, restored = []) {
  return props => lib.useFormDraft("essai", props.value, {
    active: props.active ?? true,
    editing: props.editing ?? false,
    isEmpty: value => !value.note,
    isValid: isNote,
    restore: value => { restored.push(value) },
  })
}
const stored = key => JSON.parse(localStorage.getItem(key))

test("a draft is written only after the debounce delay, under the signed-in user's key", t => {
  const lib = setup(t)
  const view = mountHook(draftHook(lib), { value: { note: "" } }, lib.react)
  view.rerender({ value: { note: "Commande riz" } })
  mock.timers.tick(lib.SAVE_DELAY_MS - 1)
  assert.equal(localStorage.getItem("predistock-draft:1:essai"), null)
  mock.timers.tick(1)
  assert.deepEqual(stored("predistock-draft:1:essai"), { savedAt: NOW + lib.SAVE_DELAY_MS, value: { note: "Commande riz" } })
  view.rerender({ value: { note: "" } })
  mock.timers.tick(lib.SAVE_DELAY_MS)
  assert.equal(localStorage.getItem("predistock-draft:1:essai"), null, "an emptied form drops its draft")
})

test("an existing draft is restored when the form opens, with its date", t => {
  const lib = setup(t)
  const restored = []
  localStorage.setItem("predistock-draft:1:essai", JSON.stringify({ savedAt: NOW - 60_000, value: { note: "Sucre" } }))
  const view = mountHook(draftHook(lib, restored), { value: { note: "" }, active: false }, lib.react)
  assert.deepEqual(restored, [], "nothing happens while the form is closed")
  view.rerender({ active: true })
  assert.deepEqual(restored, [{ note: "Sucre" }])
  assert.equal(view.result.restoredAt, NOW - 60_000)
  view.result.clear()
  assert.equal(localStorage.getItem("predistock-draft:1:essai"), null)
  assert.equal(view.result.restoredAt, null)
})

test("a draft older than seven days or of the wrong shape is ignored", t => {
  const lib = setup(t)
  const restored = []
  localStorage.setItem("predistock-draft:1:essai", JSON.stringify({ savedAt: NOW - lib.MAX_AGE_MS - 1, value: { note: "Ancien" } }))
  mountHook(draftHook(lib, restored), { value: { note: "" } }, lib.react)
  assert.deepEqual(restored, [])
  assert.equal(localStorage.getItem("predistock-draft:1:essai"), null, "an expired draft is removed")
  localStorage.setItem("predistock-draft:1:essai", JSON.stringify({ savedAt: NOW, value: { note: 42 } }))
  mountHook(draftHook(lib, restored), { value: { note: "" } }, lib.react)
  assert.deepEqual(restored, [], "isValid rejects a malformed draft")
})

test("clearAllFormDrafts removes every draft and nothing else", t => {
  const lib = setup(t)
  localStorage.setItem("predistock-draft:1:achat", "{}")
  localStorage.setItem("predistock-draft:2:vente", "{}")
  localStorage.setItem("predistock-settings", "{}")
  lib.clearAllFormDrafts()
  assert.deepEqual(localStorage.keys(), ["predistock-settings"])
  global.localStorage = { get length() { throw new Error("disabled") } }
  assert.doesNotThrow(() => lib.clearAllFormDrafts(), "a disabled storage is not an error")
})

test("password, token and secret fields are never written nor read back", t => {
  const lib = setup(t)
  const restored = []
  const view = mountHook(draftHook(lib), { value: { note: "" } }, lib.react)
  view.rerender({ value: { note: "x", password: "p4ss", nested: { apiToken: "t0k", clientSecret: "s3c", keep: 1 } } })
  mock.timers.tick(lib.SAVE_DELAY_MS)
  const raw = localStorage.getItem("predistock-draft:1:essai")
  assert.doesNotMatch(raw, /p4ss|t0k|s3c|password|Token|Secret/)
  assert.deepEqual(stored("predistock-draft:1:essai").value, { note: "x", nested: { keep: 1 } })
  localStorage.setItem("predistock-draft:1:essai", JSON.stringify({ savedAt: NOW, value: { note: "y", newPassword: "old" } }))
  mountHook(draftHook(lib, restored), { value: { note: "" } }, lib.react)
  assert.deepEqual(restored, [{ note: "y" }], "a sensitive key planted in storage is dropped on read")
})

test("drafts are isolated between users", t => {
  const lib = setup(t)
  const restored = []
  const view = mountHook(draftHook(lib), { value: { note: "" } }, lib.react)
  view.rerender({ value: { note: "Brouillon de l'utilisateur 1" } })
  mock.timers.tick(lib.SAVE_DELAY_MS)
  view.unmount()
  lib.auth.user = { id: 2 }
  mountHook(draftHook(lib, restored), { value: { note: "" } }, lib.react)
  assert.deepEqual(restored, [], "user 2 does not get user 1's draft")
  assert.ok(localStorage.getItem("predistock-draft:1:essai"), "user 1's draft is untouched")
  lib.auth.user = null
  const anonymous = mountHook(draftHook(lib), { value: { note: "" } }, lib.react)
  anonymous.rerender({ value: { note: "sans session" } })
  mock.timers.tick(lib.SAVE_DELAY_MS)
  assert.deepEqual(localStorage.keys(), ["predistock-draft:1:essai"], "nothing is stored without a signed-in user")
})

test("editing an existing record clears the creation draft and saves nothing", t => {
  const lib = setup(t)
  const restored = []
  localStorage.setItem("predistock-draft:1:essai", JSON.stringify({ savedAt: NOW, value: { note: "création" } }))
  const view = mountHook(draftHook(lib, restored), { value: { note: "fiche existante" }, editing: true }, lib.react)
  view.rerender({ value: { note: "fiche modifiée" } })
  mock.timers.tick(lib.SAVE_DELAY_MS)
  assert.deepEqual(restored, [])
  assert.equal(localStorage.getItem("predistock-draft:1:essai"), null)
})

test("a submitted form drops its draft when it closes, a still-open one keeps it", t => {
  const lib = setup(t)
  const view = mountHook(draftHook(lib), { value: { note: "" } }, lib.react)
  view.rerender({ value: { note: "à envoyer" } })
  mock.timers.tick(lib.SAVE_DELAY_MS)
  view.result.markSubmitted()
  assert.ok(localStorage.getItem("predistock-draft:1:essai"), "kept while the form is still open (refused send)")
  view.unmount()
  assert.equal(localStorage.getItem("predistock-draft:1:essai"), null)
})
