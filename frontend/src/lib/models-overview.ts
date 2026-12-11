/**
 * Page « Modèles IA » : logique pure, sans React ni réseau.
 * Lit défensivement la réponse de `GET /forecasting/modeles/overview/` et classe l'issue d'un entraînement.
 */

export const RELIABILITY_LEVELS = ["reliable", "watch", "unreliable", "indicative", "unavailable"] as const
export type ReliabilityLevel = (typeof RELIABILITY_LEVELS)[number]

export const FAILURE_REASONS = ["no_history", "insufficient_history", "other"] as const
export type FailureReason = (typeof FAILURE_REASONS)[number]

export interface OverviewFailure { productId: number | null; name: string; reason: FailureReason }

export interface OverviewRun {
  id: string
  status: string
  createdAt: string
  completedAt: string | null
  durationSeconds: number | null
  horizon: number | null
  evaluationStart: string | null
  evaluationEnd: string | null
  evaluationDays: number | null
  productsTotal: number
  productsEvaluated: number
  productsFailed: number
  failures: OverviewFailure[]
  failuresTruncated: boolean
}

export interface OverviewAlgorithm {
  name: string
  wape: number | null
  mae: number
  rmse: number
  mape: number
  score: number
  products: number
  chosenCount: number
  isBest: boolean
}

export interface OverviewReliability {
  level: ReliabilityLevel
  reason: string
  wape: number | null
  naiveWape: number | null
  windowSales: number
  errorPerProductDay: number | null
  productsMeasured: number
}

export interface OverviewAttempt { status: string; createdAt: string; completedAt: string | null }

export interface ModelsOverview {
  run: OverviewRun | null
  lastAttempt: OverviewAttempt | null
  reliability: OverviewReliability | null
  algorithms: OverviewAlgorithm[]
  thresholds: { reliableMax: number; watchMax: number; minSales: number }
}

const DEFAULT_THRESHOLDS = { reliableMax: 0.3, watchMax: 0.5, minSales: 20 }

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}
const text = (value: unknown): string | null => typeof value === "string" && value !== "" ? value : null
const num = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) ? value : null
const int = (value: unknown): number => Math.max(0, Math.round(num(value) ?? 0))

function parseFailure(value: unknown): OverviewFailure {
  const item = record(value)
  const reason = FAILURE_REASONS.find(code => code === item.reason) ?? "other"
  return { productId: num(item.product_id), name: text(item.name) ?? "", reason }
}

function parseRun(value: unknown): OverviewRun | null {
  const item = record(value)
  const id = text(item.id)
  const createdAt = text(item.created_at)
  if (!id || !createdAt) return null
  return {
    id, createdAt, status: text(item.status) ?? "",
    completedAt: text(item.completed_at), durationSeconds: num(item.duration_seconds),
    horizon: num(item.horizon), evaluationStart: text(item.evaluation_start), evaluationEnd: text(item.evaluation_end),
    evaluationDays: num(item.evaluation_days),
    productsTotal: int(item.products_total), productsEvaluated: int(item.products_evaluated), productsFailed: int(item.products_failed),
    failures: Array.isArray(item.failures) ? item.failures.map(parseFailure) : [],
    failuresTruncated: item.failures_truncated === true,
  }
}

function parseAlgorithm(value: unknown): OverviewAlgorithm | null {
  const item = record(value)
  const name = text(item.name)
  if (!name) return null
  return {
    name, wape: num(item.wape), mae: num(item.mae) ?? 0, rmse: num(item.rmse) ?? 0, mape: num(item.mape) ?? 0,
    score: num(item.score) ?? 0, products: int(item.products), chosenCount: int(item.chosen_count), isBest: item.is_best === true,
  }
}

function parseReliability(value: unknown): OverviewReliability | null {
  const item = record(value)
  const level = RELIABILITY_LEVELS.find(code => code === item.level)
  if (!level) return null
  return {
    level, reason: text(item.reason) ?? "", wape: num(item.wape), naiveWape: num(item.naive_wape),
    windowSales: num(item.window_sales) ?? 0, errorPerProductDay: num(item.error_per_product_day), productsMeasured: int(item.products_measured),
  }
}

function parseAttempt(value: unknown): OverviewAttempt | null {
  const item = record(value)
  const createdAt = text(item.created_at)
  return createdAt ? { status: text(item.status) ?? "", createdAt, completedAt: text(item.completed_at) } : null
}

/** Une réponse absente ou mal formée donne un aperçu vide, jamais une exception. */
export function parseOverview(payload: unknown): ModelsOverview {
  const root = record(payload)
  const thresholds = record(root.thresholds)
  return {
    run: parseRun(root.run),
    lastAttempt: parseAttempt(root.last_attempt),
    reliability: parseReliability(root.reliability),
    algorithms: Array.isArray(root.algorithms) ? root.algorithms.map(parseAlgorithm).filter((a): a is OverviewAlgorithm => a !== null) : [],
    thresholds: {
      reliableMax: num(thresholds.reliable_max) ?? DEFAULT_THRESHOLDS.reliableMax,
      watchMax: num(thresholds.watch_max) ?? DEFAULT_THRESHOLDS.watchMax,
      minSales: num(thresholds.min_sales) ?? DEFAULT_THRESHOLDS.minSales,
    },
  }
}

export function levelTone(level: ReliabilityLevel): "success" | "warning" | "danger" | "neutral" {
  return level === "reliable" ? "success" : level === "watch" ? "warning" : level === "unreliable" ? "danger" : "neutral"
}

/** La dernière tentative a échoué alors que les chiffres affichés viennent d'un calcul plus ancien (ou d'aucun). */
export function lastAttemptFailed(overview: ModelsOverview): boolean {
  const attempt = overview.lastAttempt
  if (!attempt || attempt.status !== "FAILED") return false
  return !overview.run || attempt.createdAt > overview.run.createdAt
}

/** Un calcul est en cours côté serveur (lancé ici ou par un autre utilisateur). */
export function attemptRunning(overview: ModelsOverview): boolean {
  const attempt = overview.lastAttempt
  return !!attempt && attempt.status === "RUNNING" && (!overview.run || attempt.createdAt > overview.run.createdAt)
}

export type TrainingOutcome =
  | { kind: "partial" }
  | { kind: "failed"; reason: string | null }
  | { kind: "throttled" }
  | { kind: "other" }

/** Classe l'erreur levée par `runForecast` : partiel, échoué, quota atteint ou autre. */
export function classifyTrainingError(error: unknown): TrainingOutcome {
  const item = record(error)
  const job = record(item.job)
  if (job.status === "PARTIAL") return { kind: "partial" }
  if (job.status === "FAILED") return { kind: "failed", reason: text(job.error) }
  const response = record(item.response)
  if (response.status === 429) return { kind: "throttled" }
  return { kind: "other" }
}

export const QUEUE_HINT_AFTER_MS = 30_000

/** Un job resté « en file » trop longtemps : le worker de traitement ne tourne probablement pas. */
export function queuedTooLong(status: string | null, startedAt: number, now: number): boolean {
  return status === "QUEUED" && now - startedAt >= QUEUE_HINT_AFTER_MS
}
