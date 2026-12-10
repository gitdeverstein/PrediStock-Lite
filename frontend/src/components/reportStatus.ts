export type ReportStatus = "done" | "running" | "failed" | "unknown"

/** Statuts enregistrés par le serveur (« Terminé », « En cours », « échec ») → état affiché. */
export function reportStatus(status: string | undefined): ReportStatus {
  switch (status?.toLowerCase()) {
    case "terminé": return "done"
    case "en cours": return "running"
    case "échec": return "failed"
    default: return "unknown"
  }
}

export const REPORT_STATUS_TONE: Record<ReportStatus, string> = { done: "success", running: "warning", failed: "danger", unknown: "neutral" }
