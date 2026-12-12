import { useCallback, useEffect, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import type { ImportIssue, ImportJob, ImportMode, ImportPreview } from "@/lib/full-import"
import { currentImport, executeImport, importStatus, previewImport, readImportError } from "@/services/fullImportService"

/** Import suivi, retrouvé après un rechargement de la page. */
const JOB_KEY = "predistock.full-import.job"
const POLL_MS = 1000

export type ImportView =
  | { name: "closed" }
  | { name: "analyzing" }
  | { name: "invalid"; code: string | null; issues: ImportIssue[]; total: number }
  | { name: "choice"; preview: ImportPreview }
  | { name: "cancelled" }
  | { name: "confirm"; mode: ImportMode; preview: ImportPreview }
  | { name: "writing"; job: ImportJob | null }
  | { name: "success"; job: ImportJob }
  | { name: "failure"; code: string | null; message: string; issues: ImportIssue[] }

function remember(jobId: string | null) {
  try {
    if (jobId) sessionStorage.setItem(JOB_KEY, jobId)
    else sessionStorage.removeItem(JOB_KEY)
  } catch { /* stockage indisponible : seul l'import encore actif sera retrouvé */ }
}

function remembered(): string | null {
  try { return sessionStorage.getItem(JOB_KEY) } catch { return null }
}

/** Étapes de l'import complet : une seule vue à la fois, pilotée par les réponses du serveur. */
export function useFullImport() {
  const queryClient = useQueryClient()
  const [view, setView] = useState<ImportView>({ name: "closed" })
  const [jobId, setJobId] = useState<string | null>(null)
  const file = useRef<File | null>(null)
  const request = useRef<AbortController | null>(null)

  const finish = useCallback((job: ImportJob) => {
    setJobId(null)
    if (job.status === "DONE") {
      setView({ name: "success", job })
      // Tout ce qui est affiché vient de données qui ont changé.
      void queryClient.invalidateQueries()
      window.dispatchEvent(new Event("predistock:inventory"))
    } else {
      setView({ name: "failure", code: null, message: job.message, issues: job.result.issues ?? [] })
    }
  }, [queryClient])

  const follow = useCallback((job: ImportJob) => {
    remember(job.job_id)
    if (job.status === "DONE" || job.status === "FAILED") { finish(job); return }
    setJobId(job.job_id)
    setView({ name: "writing", job })
  }, [finish])

  // Après un rechargement : l'import encore actif, sinon le résultat de celui qui était suivi.
  useEffect(() => {
    let active = true
    void (async () => {
      const job = await currentImport()
      const previous = remembered()
      const found = job ?? (previous ? await importStatus(previous) : null)
      if (active && found) follow(found)
    })().catch(error => { if (readImportError(error).code === "not_found") remember(null) })
    return () => { active = false }
  }, [follow])

  useEffect(() => {
    if (!jobId) return
    let active = true
    let timer = 0
    const poll = async () => {
      try {
        const job = await importStatus(jobId)
        if (!active) return
        if (job.status === "DONE" || job.status === "FAILED") { finish(job); return }
        setView({ name: "writing", job })
      } catch (error) {
        if (!active) return
        if (readImportError(error).code === "not_found") {
          setJobId(null)
          remember(null)
          setView({ name: "failure", code: "not_found", message: "", issues: [] })
          return
        }
        // Coupure passagère : l'import continue côté serveur, on redemande.
      }
      timer = window.setTimeout(() => { void poll() }, POLL_MS)
    }
    timer = window.setTimeout(() => { void poll() }, POLL_MS)
    return () => { active = false; window.clearTimeout(timer) }
  }, [jobId, finish])

  useEffect(() => () => request.current?.abort(), [])

  const analyze = useCallback(async (next: File) => {
    file.current = next
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setView({ name: "analyzing" })
    try {
      const preview = await previewImport(next, controller.signal)
      if (!controller.signal.aborted) setView({ name: "choice", preview })
    } catch (error) {
      if (!controller.signal.aborted) setView({ name: "invalid", ...readImportError(error) })
    }
  }, [])

  const execute = useCallback(async (preview: ImportPreview, mode: ImportMode, confirmation: string) => {
    setView({ name: "writing", job: null })
    try {
      const id = await executeImport(preview.token, mode, confirmation)
      remember(id)
      setJobId(id)
    } catch (error) {
      const { code, issues } = readImportError(error)
      // Sans réponse, la demande a pu aboutir : on ne conclut à un échec qu'après avoir vérifié.
      const job = code === "network" ? await currentImport().catch(() => null) : null
      if (job) follow(job)
      else setView({ name: "failure", code, message: "", issues })
    }
  }, [follow])

  return {
    view,
    analyze,
    execute,
    confirm: (mode: ImportMode, preview: ImportPreview) => setView({ name: "confirm", mode, preview }),
    back: (preview: ImportPreview) => setView({ name: "choice", preview }),
    cancel: () => { request.current?.abort(); setView({ name: "cancelled" }) },
    close: () => { remember(null); file.current = null; setView({ name: "closed" }) },
    /** Faux si le fichier n'est plus en mémoire (page rechargée) : il faut le choisir de nouveau. */
    retry: () => {
      remember(null)
      if (!file.current) return false
      void analyze(file.current)
      return true
    },
  }
}

export type FullImport = ReturnType<typeof useFullImport>
