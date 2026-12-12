import { isAxiosError } from "axios"
import api from "@/lib/api-client"
import type { ImportIssue, ImportJob, ImportMode, ImportPreview } from "@/lib/full-import"
import { isoDay } from "@/lib/filenames"

const BASE = "/core/data-import"

export async function previewImport(file: File, signal: AbortSignal): Promise<ImportPreview> {
  const body = new FormData()
  body.append("file", file)
  // La vérification lit tout le classeur : plus long que le délai par défaut du client.
  return (await api.post<ImportPreview>(`${BASE}/preview/`, body, { signal, timeout: 180_000 })).data
}

export async function executeImport(token: string, mode: ImportMode, confirmation: string): Promise<string> {
  return (await api.post<{ job_id: string }>(`${BASE}/execute/`, { token, mode, confirmation })).data.job_id
}

export async function currentImport(): Promise<ImportJob | null> {
  return (await api.get<{ job: ImportJob | null }>(`${BASE}/status/`)).data.job
}

export async function importStatus(jobId: string): Promise<ImportJob> {
  return (await api.get<ImportJob>(`${BASE}/status/${jobId}/`)).data
}

export async function skippedCsv(jobId: string, titre: string): Promise<Blob> {
  const query = new URLSearchParams({ titre, date: isoDay() })
  return (await api.get<Blob>(`${BASE}/status/${jobId}/skipped/?${query}`, { responseType: "blob" })).data
}

export interface ImportError { code: string | null; issues: ImportIssue[]; total: number }

export function readImportError(error: unknown): ImportError {
  if (!isAxiosError(error)) return { code: null, issues: [], total: 0 }
  if (!error.response) return { code: "network", issues: [], total: 0 }
  const body = error.response.data as { data?: { code?: string; issues?: ImportIssue[]; total?: number } } | undefined
  const code = error.response.status === 429 ? "throttled" : body?.data?.code ?? null
  return { code, issues: body?.data?.issues ?? [], total: body?.data?.total ?? 0 }
}
