export interface BackupRunInfo {
  status: "CREATED" | "UNCHANGED" | "FAILED"
  trigger: "AUTO" | "MANUAL"
  finished_at: string | null
  file_name: string
  size_bytes: number | null
  error: string
}

export interface BackupStatus {
  configured: boolean
  destination: string | null
  /** cloud : OneDrive détecté ; custom : dossier choisi ; local : copie sur ce PC seulement ; off : coupé. */
  destination_kind: "cloud" | "custom" | "local" | "off"
  interval_minutes: number
  keep_days: number
  scheduled: boolean
  last_success: BackupRunInfo | null
  last_run: BackupRunInfo | null
}

/** Plus de trois intervalles sans passage : la sauvegarde automatique du serveur est bloquée. */
export function isBackupStale(status: BackupStatus, now = Date.now()): boolean {
  if (!status.configured || !status.scheduled) return false
  const last = status.last_run?.finished_at ? Date.parse(status.last_run.finished_at) : NaN
  return Number.isNaN(last) || now - last > 3 * status.interval_minutes * 60_000
}
