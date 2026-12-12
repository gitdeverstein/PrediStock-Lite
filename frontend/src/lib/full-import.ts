/**
 * Import complet (classeur Excel) : forme des réponses de `/api/core/data-import/` et calculs purs des boîtes
 * de dialogue. Les clés de `added` sont les noms de feuilles, celles de `erased` les modèles (`catalogue.product`).
 */
export type ImportMode = "replace" | "append"
export type ImportStep = "validation" | "sauvegarde" | "suppression" | "insertion"
export type Counts = Record<string, number>

export interface ImportIssue { sheet: string; row: number | null; column: string | null; message: string }

export interface ImportPreview {
  token: string
  expires_at: string
  replace: { allowed: boolean; blocked_code: string | null; erased: Counts; added: Counts }
  append: { allowed: boolean; added: Counts; skipped_count: number; issues: ImportIssue[] }
}

export interface ImportJob {
  job_id: string
  mode: ImportMode
  status: "QUEUED" | "RUNNING" | "DONE" | "FAILED"
  step: ImportStep | null
  percent: number
  waiting_worker: boolean
  message: string
  result: { added?: Counts; erased?: Counts; skipped_count?: number; backup_name?: string | null; issues?: ImportIssue[] }
}

export const CONFIRMATION_WORD = "EFFACER"

const ERROR_CODES = [
  "missing_file", "file_too_large", "invalid_workbook", "token_expired", "confirmation_required",
  "replace_disabled", "backup_disabled", "import_running", "not_found", "throttled", "network",
]

/** Clé de traduction d'un code d'erreur ; un code inconnu donne un message générique. */
export function importErrorKey(code: string | null): string {
  return `settingsPage.data.errors.${code && ERROR_CODES.includes(code) ? code : "unknown"}`
}

export function totalCount(counts: Counts | undefined): number {
  return Object.values(counts ?? {}).reduce((sum, value) => sum + value, 0)
}

/** Lignes non nulles, dans l'ordre inverse de la suppression pour `erased` (référentiels d'abord). */
export function countRows(counts: Counts | undefined, reverse = false): [string, number][] {
  const rows = Object.entries(counts ?? {}).filter(([, value]) => value > 0)
  return reverse ? rows.reverse() : rows
}

/** `catalogue.product` → `catalogue_product` : un point séparerait la clé de traduction. */
export function countKey(key: string): string {
  return key.replace(/\./g, "_")
}

export function groupIssues(issues: ImportIssue[]): [string, ImportIssue[]][] {
  const groups = new Map<string, ImportIssue[]>()
  for (const issue of issues) {
    const group = groups.get(issue.sheet)
    if (group) group.push(issue)
    else groups.set(issue.sheet, [issue])
  }
  return [...groups]
}
