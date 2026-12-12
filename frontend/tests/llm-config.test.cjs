// Lot (d) : configuration de l'IA (lecture défensive, codes d'erreur, quotas, suggestion de fournisseur).
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const ts = require("typescript")

function load(file) {
  const source = fs.readFileSync(path.join(__dirname, "..", file), "utf8")
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  const module_ = { exports: {} }
  new Function("exports", "module", "require", outputText)(module_.exports, module_, require)
  return module_.exports
}
const lib = load("src/lib/llm-config.ts")

const FULL = {
  configured: true, encryption_available: true, chat_forced_by_env: false,
  providers: [{ id: "gemini", label: "Google Gemini" }, { id: "openai", label: "OpenAI" }],
  provider_hints: [{ prefix: "sk-ant-", provider: "anthropic" }, { prefix: "AIza", provider: "gemini" }, { prefix: "sk-", provider: "openai" }],
  provider: "gemini", provider_label: "Google Gemini", key_hint: "…6789", selected_model: "gemini-a",
  models: [{ id: "gemini-a", label: "A", vision: true }, { id: "gemini-b", label: "B", vision: null }, { id: "gemini-c", label: "C", vision: false }],
  detected_at: "2026-12-12T10:00:00+00:00", single_model: false, selection_lost: false,
  chat_enabled: true, chat_active: true, privacy_accepted_at: "2026-12-12T10:00:00+00:00",
  data_sent: { chat: "question_text", ocr: "document_images" },
  rate_limits: { supported: false, values: {}, at: null, indicative: true },
}

test("parses a full state", () => {
  const state = lib.parseLlmConfig(FULL)
  assert.equal(state.keyHint, "…6789")
  assert.equal(state.selectedModel, "gemini-a")
  assert.deepEqual(state.models.map(m => m.vision), [true, null, false])
  assert.equal(state.chatActive, true)
  assert.equal(state.rateLimits.supported, false)
  assert.equal(state.providers.length, 2)
})

test("never trusts a malformed payload", () => {
  for (const bad of [null, undefined, 42, "x", [], { models: "oops", providers: 3, rate_limits: "x", data_sent: null }]) {
    const state = lib.parseLlmConfig(bad)
    assert.equal(state.configured, false)
    assert.deepEqual(state.models, [])
    assert.equal(state.selectedModel, "")
    assert.equal(state.keyHint, null)
    assert.equal(state.encryptionAvailable, true)
    assert.deepEqual(state.dataSent, { chat: "question_text", ocr: "document_images" })
  }
  const state = lib.parseLlmConfig({ models: [null, { id: "" }, { id: "ok", vision: "yes" }, 7], rate_limits: { values: { a: "1", b: 2 } } })
  assert.deepEqual(state.models, [{ id: "ok", label: "ok", vision: null }])
  assert.deepEqual(state.rateLimits.values, { a: "1" })
})

test("an unavailable encryption is only reported when the server says so", () => {
  assert.equal(lib.parseLlmConfig({ encryption_available: false }).encryptionAvailable, false)
  assert.equal(lib.parseLlmConfig({}).encryptionAvailable, true)
})

test("parses the usage summary and ignores absurd numbers", () => {
  const usage = lib.parseLlmUsage({
    period_days: 7, measured_by: "predistock",
    totals: { requests: 5, errors: 1, input_tokens: 100, output_tokens: 40, avg_latency_ms: 120, last_used_at: "2026-12-12T10:00:00Z" },
    by_model: [{ provider: "gemini", model: "m1", requests: 5, errors: -3, input_tokens: "x", output_tokens: 40, avg_latency_ms: null, last_used_at: null }],
    by_feature: [{ feature: "chat", requests: 5 }], by_day: [{ day: "2026-12-12", requests: 5, tokens: 140 }, null],
  })
  assert.equal(lib.totalTokens(usage.totals), 140)
  assert.equal(usage.byModel[0].errors, 0)
  assert.equal(usage.byModel[0].inputTokens, 0)
  assert.equal(usage.byDay.length, 1)
  assert.equal(lib.errorRate(usage.totals), 20)
  assert.equal(lib.errorRate({ requests: 0, errors: 0 }), 0)
  assert.deepEqual(lib.parseLlmUsage(null).byDay, [])
})

test("extracts a stable error code", () => {
  const withCode = code => ({ response: { status: 400, data: { success: false, message: "x", data: { code } } } })
  assert.equal(lib.llmErrorCode(withCode("invalid_key")), "invalid_key")
  assert.equal(lib.llmErrorCode({ response: { status: 429, data: { detail: "throttled" } } }), "throttled")
  assert.equal(lib.llmErrorCode({ response: { status: 403, data: {} } }), "forbidden")
  assert.equal(lib.llmErrorCode({ response: { status: 500 } }), "http_5xx")
  assert.equal(lib.llmErrorCode({ response: { status: 418 } }), "http_4xx")
  assert.equal(lib.llmErrorCode(new Error("Network Error")), "network")
  assert.equal(lib.llmErrorCode(null), "network")
})

test("unknown codes use the generic message", () => {
  assert.equal(lib.errorTextKey("invalid_key"), "settingsPage.ai.errors.invalid_key")
  assert.equal(lib.errorTextKey("http_5xx"), "settingsPage.ai.errors.generic")
  assert.equal(lib.errorTextKey("<script>"), "settingsPage.ai.errors.generic")
})

test("suggests a provider from the key prefix, the longest prefix winning", () => {
  const hints = lib.parseLlmConfig(FULL).providerHints
  assert.equal(lib.suggestProvider("sk-ant-api03-abc", hints), "anthropic")
  assert.equal(lib.suggestProvider("sk-proj-abc", hints), "openai")
  assert.equal(lib.suggestProvider("AIzaSyABC", hints), "gemini")
  assert.equal(lib.suggestProvider("abcdef0123456789", hints), null)
  assert.equal(lib.suggestProvider("", hints), null)
})

test("describes quota headers and orders them", () => {
  assert.deepEqual(lib.describeRateLimit("anthropic-ratelimit-requests-remaining"), { kind: "requests", field: "remaining" })
  assert.deepEqual(lib.describeRateLimit("anthropic-ratelimit-input-tokens-reset"), { kind: "inputTokens", field: "reset" })
  assert.deepEqual(lib.describeRateLimit("anthropic-ratelimit-output-tokens-limit"), { kind: "outputTokens", field: "limit" })
  assert.deepEqual(lib.describeRateLimit("x-ratelimit-limit-requests"), { kind: "requests", field: "limit" })
  assert.deepEqual(lib.describeRateLimit("x-ratelimit-remaining-tokens"), { kind: "tokens", field: "remaining" })
  assert.deepEqual(lib.describeRateLimit("x-ratelimit-limit-req-minute"), { kind: "requests", field: "limit" })
  assert.deepEqual(lib.describeRateLimit("Retry-After"), { kind: "retryAfter", field: null })
  assert.equal(lib.describeRateLimit("x-ratelimit-something").kind, "other")
  const rows = lib.rateLimitRows({
    "retry-after": "3", "x-ratelimit-reset-tokens": "1s", "x-ratelimit-remaining-requests": "9",
    "x-ratelimit-limit-requests": "60", "x-ratelimit-limit-tokens": "1000",
  })
  assert.deepEqual(rows.map(row => row.name), [
    "x-ratelimit-limit-requests", "x-ratelimit-remaining-requests", "x-ratelimit-limit-tokens", "x-ratelimit-reset-tokens", "retry-after",
  ])
})

test("only a model that is known to read images opens the OCR", () => {
  assert.equal(lib.readsImages({ vision: true }), true)
  assert.equal(lib.readsImages({ vision: false }), false)
  assert.equal(lib.readsImages({ vision: null }), false)
})

test("the key can only be submitted when everything is filled and nothing is pending", () => {
  assert.equal(lib.canSubmitKey("gemini", "AIza123", false), true)
  assert.equal(lib.canSubmitKey("", "AIza123", false), false)
  assert.equal(lib.canSubmitKey("gemini", "   ", false), false)
  assert.equal(lib.canSubmitKey("gemini", "AIza123", true), false)
})

test("every error code of the API has a text in the interface, in French and English", () => {
  const views = path.join(__dirname, "..", "..", "backend", "apps", "core", "llm", "views.py")
  if (!fs.existsSync(views)) return // le dossier backend n'est pas toujours présent (déploiement du seul frontend)
  const block = fs.readFileSync(views, "utf8").split("ERRORS = {")[1].split("\n}\n")[0]
  const codes = [...block.matchAll(/^\s+'(\w+)': \(\d+,/gm)].map(match => match[1])
  assert.ok(codes.length >= 15, `expected the API error codes, found ${codes.length}`)
  const locales = ["fr", "en"].map(name => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "locales", name, "translation.json"), "utf8")))
  for (const code of [...codes, "invalid_period"]) {
    assert.ok(lib.KNOWN_ERROR_CODES.includes(code), `${code} is not handled by the interface`)
    for (const locale of locales) assert.equal(typeof locale.settingsPage.ai.errors[code], "string", `${code} has no text`)
  }
  for (const code of lib.KNOWN_ERROR_CODES) for (const locale of locales) assert.equal(typeof locale.settingsPage.ai.errors[code], "string", code)
})
