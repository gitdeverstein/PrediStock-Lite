/** Configuration de l'IA de texte (clé API saisie dans le site) : types, lecture défensive, erreurs, quotas. */

export type LlmProviderId = "gemini" | "anthropic" | "mistral" | "openai"
export type LlmUsagePeriod = "7d" | "30d"

export type LlmFeature = "ocr" | "chat"
export const LLM_FEATURES: readonly LlmFeature[] = ["ocr", "chat"]
export type VisionState = "yes" | "no" | "unknown"
export type VisionSource = "api" | "probe" | "table"

export interface LlmProvider { id: string; label: string }
export interface LlmModel {
  id: string
  label: string
  /** Lecture d'images : `yes`, `no` ou `unknown` (inconnu n'ouvre jamais l'OCR), et d'où vient l'information. */
  visionState: VisionState
  visionSource: VisionSource | null
}
export interface LlmAssignment { model: string; at: string | null }
export interface LlmRateLimits { supported: boolean; values: Record<string, string>; at: string | null }

export interface LlmConfigState {
  configured: boolean
  encryptionAvailable: boolean
  chatForcedByEnv: boolean
  providers: LlmProvider[]
  providerHints: { prefix: string; provider: string }[]
  provider: string | null
  providerLabel: string | null
  keyHint: string | null
  assignments: Record<LlmFeature, LlmAssignment | null>
  lostFeatures: LlmFeature[]
  ocrForcedByEnv: boolean
  models: LlmModel[]
  detectedAt: string | null
  singleModel: boolean
  chatEnabled: boolean
  chatActive: boolean
  privacyAcceptedAt: string | null
  dataSent: { chat: string; ocr: string }
  rateLimits: LlmRateLimits
}

/** Ce qui s'est réellement passé lors d'une affectation (jamais un succès silencieux en cas de redirection). */
export interface LlmAssignmentResult {
  assigned: { feature: LlmFeature; model: string }[]
  redirected: boolean
  reason: "no_vision" | "unconfirmed" | null
  suggestions: string[]
  /** Modèle du chat remplacé par la redirection, sinon vide. */
  replaced: string
}
export interface LlmProbeResult { model: string; state: "yes" | "no"; detail: string }
export interface LlmMutationOutcome { state: LlmConfigState; result: LlmAssignmentResult | null; probe: LlmProbeResult | null }

export interface LlmUsageRow {
  requests: number
  errors: number
  inputTokens: number
  outputTokens: number
  avgLatencyMs: number | null
  lastUsedAt: string | null
}
export interface LlmUsageSummary {
  periodDays: number
  totals: LlmUsageRow
  byModel: (LlmUsageRow & { provider: string; model: string })[]
  byFeature: (LlmUsageRow & { feature: string })[]
  byDay: { day: string; requests: number; tokens: number }[]
}

type Dict = Record<string, unknown>
const dict = (value: unknown): Dict => (value && typeof value === "object" && !Array.isArray(value) ? (value as Dict) : {})
const text = (value: unknown, fallback = ""): string => (typeof value === "string" ? value : fallback)
const nullableText = (value: unknown): string | null => (typeof value === "string" && value ? value : null)
const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0)
const flag = (value: unknown): boolean => value === true
const isFeature = (value: unknown): value is LlmFeature => value === "ocr" || value === "chat"
const list = (value: unknown): Dict[] => (Array.isArray(value) ? value.filter((item): item is Dict => !!item && typeof item === "object") : [])

const visionState = (item: Dict): VisionState =>
  item.vision_state === "yes" || item.vision_state === "no" || item.vision_state === "unknown" ? item.vision_state
    : item.vision === true ? "yes" : item.vision === false ? "no" : "unknown"
const visionSource = (value: unknown): VisionSource | null => (value === "api" || value === "probe" || value === "table" ? value : null)

const parseAssignment = (value: unknown): LlmAssignment | null => {
  const entry = dict(value)
  return typeof entry.model === "string" && entry.model ? { model: entry.model, at: nullableText(entry.at) } : null
}

export function parseLlmConfig(raw: unknown): LlmConfigState {
  const data = dict(raw)
  const assigned = dict(data.assignments)
  const limits = dict(data.rate_limits)
  const sent = dict(data.data_sent)
  const values: Record<string, string> = {}
  for (const [name, value] of Object.entries(dict(limits.values))) if (typeof value === "string") values[name] = value
  return {
    configured: flag(data.configured),
    encryptionAvailable: data.encryption_available !== false,
    chatForcedByEnv: flag(data.chat_forced_by_env),
    providers: list(data.providers).map(item => ({ id: text(item.id), label: text(item.label) })).filter(item => item.id),
    providerHints: list(data.provider_hints).map(item => ({ prefix: text(item.prefix), provider: text(item.provider) })).filter(item => item.prefix),
    provider: nullableText(data.provider),
    providerLabel: nullableText(data.provider_label),
    keyHint: nullableText(data.key_hint),
    assignments: { ocr: parseAssignment(assigned.ocr), chat: parseAssignment(assigned.chat) },
    lostFeatures: (Array.isArray(data.lost_features) ? data.lost_features : []).filter(isFeature),
    ocrForcedByEnv: flag(data.ocr_forced_by_env),
    models: list(data.models).map(item => ({
      id: text(item.id), label: text(item.label, text(item.id)),
      visionState: visionState(item), visionSource: visionSource(item.vision_source),
    })).filter(item => item.id),
    detectedAt: nullableText(data.detected_at),
    singleModel: flag(data.single_model),
    chatEnabled: flag(data.chat_enabled),
    chatActive: flag(data.chat_active),
    privacyAcceptedAt: nullableText(data.privacy_accepted_at),
    dataSent: { chat: text(sent.chat, "question_text"), ocr: text(sent.ocr, "document_images") },
    rateLimits: { supported: limits.supported !== false, values, at: nullableText(limits.at) },
  }
}

/** Lit la réponse d'une affectation ou d'un test : l'état à jour, plus `result` ou `probe` s'il y en a un. */
export function parseLlmOutcome(raw: unknown): LlmMutationOutcome {
  const data = dict(raw)
  const result = dict(data.result)
  const probe = dict(data.probe)
  return {
    state: parseLlmConfig(raw),
    result: Object.keys(result).length === 0 ? null : {
      assigned: list(result.assigned).filter(item => isFeature(item.feature) && typeof item.model === "string")
        .map(item => ({ feature: item.feature as LlmFeature, model: item.model as string })),
      redirected: flag(result.redirected),
      reason: result.reason === "no_vision" || result.reason === "unconfirmed" ? result.reason : null,
      suggestions: (Array.isArray(result.suggestions) ? result.suggestions : []).filter((id): id is string => typeof id === "string"),
      replaced: text(result.replaced),
    },
    probe: typeof probe.model === "string" && (probe.state === "yes" || probe.state === "no")
      ? { model: probe.model, state: probe.state, detail: text(probe.detail) } : null,
  }
}

const usageRow = (item: Dict): LlmUsageRow => ({
  requests: count(item.requests), errors: count(item.errors),
  inputTokens: count(item.input_tokens), outputTokens: count(item.output_tokens),
  avgLatencyMs: typeof item.avg_latency_ms === "number" ? item.avg_latency_ms : null,
  lastUsedAt: nullableText(item.last_used_at),
})

export function parseLlmUsage(raw: unknown): LlmUsageSummary {
  const data = dict(raw)
  return {
    periodDays: count(data.period_days),
    totals: usageRow(dict(data.totals)),
    byModel: list(data.by_model).map(item => ({ ...usageRow(item), provider: text(item.provider), model: text(item.model) })),
    byFeature: list(data.by_feature).map(item => ({ ...usageRow(item), feature: text(item.feature) })),
    byDay: list(data.by_day).map(item => ({ day: text(item.day), requests: count(item.requests), tokens: count(item.tokens) })),
  }
}

/** Code d'erreur stable renvoyé par l'API (`data.code`), sinon le statut HTTP, sinon « network ». */
export function llmErrorCode(error: unknown): string {
  const response = dict(dict(error).response)
  const code = dict(dict(response.data).data).code
  if (typeof code === "string" && code) return code
  const status = response.status
  if (status === 429) return "throttled"
  if (status === 403) return "forbidden"
  if (typeof status === "number") return `http_${status >= 500 ? "5xx" : "4xx"}`
  return "network"
}

/** Codes pour lesquels l'interface a un texte dédié ; les autres reçoivent le texte générique. */
export const KNOWN_ERROR_CODES = [
  "invalid_format", "unsupported_provider", "invalid_key", "rate_limited", "unreachable", "bad_response", "timeout",
  "incomplete", "encryption_unavailable", "no_models", "not_configured", "single_model", "unknown_model",
  "key_unreadable", "privacy_not_accepted", "invalid_period", "throttled", "forbidden", "network",
  "vision_untested", "unknown_feature", "rejected",
] as const
export const errorTextKey = (code: string): string =>
  (KNOWN_ERROR_CODES as readonly string[]).includes(code) ? `settingsPage.ai.errors.${code}` : "settingsPage.ai.errors.generic"

/** Fournisseur probable d'après le préfixe de la clé ; le préfixe le plus long gagne. Mistral n'en a pas. */
export function suggestProvider(key: string, hints: LlmConfigState["providerHints"]): string | null {
  const match = hints.filter(hint => key.startsWith(hint.prefix)).sort((a, b) => b.prefix.length - a.prefix.length)[0]
  return match ? match.provider : null
}

export type RateLimitKind = "requests" | "tokens" | "inputTokens" | "outputTokens" | "retryAfter" | "other"
export type RateLimitField = "limit" | "remaining" | "reset" | null

/** Reconnaît un en-tête de quota (`anthropic-ratelimit-input-tokens-remaining`, `x-ratelimit-limit-requests`, `retry-after`). */
export function describeRateLimit(name: string): { kind: RateLimitKind; field: RateLimitField } {
  const lowered = name.toLowerCase()
  if (lowered === "retry-after") return { kind: "retryAfter", field: null }
  const field: RateLimitField = lowered.includes("remaining") ? "remaining" : lowered.includes("reset") ? "reset" : lowered.includes("limit") && !lowered.endsWith("ratelimit") ? "limit" : null
  const stripped = lowered.replace(/^(anthropic-ratelimit|x-ratelimit)-?/, "")
  const kind: RateLimitKind = stripped.includes("input-tokens") ? "inputTokens" : stripped.includes("output-tokens") ? "outputTokens"
    : stripped.includes("token") ? "tokens" : stripped.includes("req") ? "requests" : "other"
  return { kind, field }
}

const FIELD_ORDER: Record<string, number> = { limit: 0, remaining: 1, reset: 2 }
const KIND_ORDER: RateLimitKind[] = ["requests", "tokens", "inputTokens", "outputTokens", "retryAfter", "other"]

/** Lignes des quotas, regroupées par type (requêtes, tokens…) puis limite / restant / remise à zéro. */
export function rateLimitRows(values: Record<string, string>): { name: string; kind: RateLimitKind; field: RateLimitField; value: string }[] {
  return Object.entries(values)
    .map(([name, value]) => ({ name, value, ...describeRateLimit(name) }))
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)
      || (FIELD_ORDER[a.field ?? ""] ?? 9) - (FIELD_ORDER[b.field ?? ""] ?? 9) || a.name.localeCompare(b.name))
}

export const totalTokens = (row: Pick<LlmUsageRow, "inputTokens" | "outputTokens">): number => row.inputTokens + row.outputTokens

/** Part des appels en erreur, en pourcentage entier (0 sans appel). */
export const errorRate = (row: Pick<LlmUsageRow, "requests" | "errors">): number =>
  row.requests > 0 ? Math.round((row.errors / row.requests) * 100) : 0

/** Un modèle peut-il servir l'OCR ? Seul `yes` : inconnu n'ouvre jamais l'OCR. */
export const readsImages = (model: Pick<LlmModel, "visionState">): boolean => model.visionState === "yes"

/**
 * Ce que la boîte d'affectation propose pour l'OCR :
 * - `allowed` : la lecture d'images est confirmée ;
 * - `no_vision` : le modèle ne lit pas les images ; choisir l'OCR l'affectera au chat, avec une alerte ;
 * - `needs_test` : non confirmé ; il faut le tester avant de l'affecter à l'OCR ;
 * - `unavailable` : aucun modèle de la liste ne lit (ou ne peut lire) les images, l'OCR est désactivé.
 */
export type OcrChoice = "allowed" | "no_vision" | "needs_test" | "unavailable"
export function ocrChoice(model: Pick<LlmModel, "visionState">, models: Pick<LlmModel, "visionState">[]): OcrChoice {
  if (!models.some(candidate => candidate.visionState !== "no")) return "unavailable"
  return model.visionState === "yes" ? "allowed" : model.visionState === "no" ? "no_vision" : "needs_test"
}

/** Le bouton « Confirmer » est-il actif ? L'OCR exige une lecture confirmée, ou un modèle déjà connu comme non lisant (redirection). */
export const canConfirm = (feature: LlmFeature, choice: OcrChoice, pending: boolean): boolean =>
  !pending && (feature === "chat" || choice === "allowed" || choice === "no_vision")

/** Usages déjà confiés à un modèle, pour les badges de la liste. */
export const featuresOf = (modelId: string, assignments: LlmConfigState["assignments"]): LlmFeature[] =>
  LLM_FEATURES.filter(feature => assignments[feature]?.model === modelId)

export const modelLabel = (models: Pick<LlmModel, "id" | "label">[], id: string): string =>
  models.find(model => model.id === id)?.label ?? id

export type AssignmentKind = "assigned" | "no_vision" | "unconfirmed"
export interface AssignmentNotice {
  kind: AssignmentKind
  feature: LlmFeature
  model: string
  replaced: string
  /** Modèles compatibles OCR à proposer à la place (vide : aucun). */
  suggestions: string[]
}
/** Résume le résultat serveur pour l'interface : le premier usage réellement affecté, et pourquoi. */
export function describeAssignment(result: LlmAssignmentResult): AssignmentNotice {
  const first = result.assigned[0] ?? { feature: "chat" as LlmFeature, model: "" }
  const kind: AssignmentKind = result.redirected ? (result.reason === "unconfirmed" ? "unconfirmed" : "no_vision") : "assigned"
  return { kind, feature: first.feature, model: first.model, replaced: result.replaced, suggestions: result.suggestions }
}

/** L'administrateur peut-il enregistrer ? Un champ vide ou en cours d'envoi bloque le bouton. */
export const canSubmitKey = (provider: string, key: string, pending: boolean): boolean =>
  !pending && provider.trim() !== "" && key.trim().length > 0
