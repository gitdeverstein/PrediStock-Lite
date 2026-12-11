import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { isAxiosError } from "axios"
import { toast } from "sonner"
import { DatabaseBackup, LoaderCircle } from "lucide-react"
import api from "@/lib/api-client"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { formatDateTime } from "@/components/achat-vente/format"

interface BackupRunInfo {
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

const BACKUP_STATUS_KEY = ["backup-status"] as const

/** Plus de trois intervalles sans passage : la sauvegarde automatique du serveur est bloquée. */
export function isBackupStale(status: BackupStatus, now = Date.now()): boolean {
  if (!status.configured || !status.scheduled) return false
  const last = status.last_run?.finished_at ? Date.parse(status.last_run.finished_at) : NaN
  return Number.isNaN(last) || now - last > 3 * status.interval_minutes * 60_000
}

/** Carte « Sauvegardes » de Paramètres, réservée à l'administrateur. */
export function BackupCard() {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const [running, setRunning] = useState(false)
  const { data: status, isPending, isError } = useQuery({
    queryKey: BACKUP_STATUS_KEY,
    queryFn: async () => (await api.get<BackupStatus>("/core/backups/")).data,
    refetchInterval: 60_000,
  })

  const size = (bytes: number | null) =>
    bytes == null ? "" : new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(bytes / 1024)

  const runNow = async () => {
    setRunning(true)
    try {
      const { data } = await api.post<BackupRunInfo>("/core/backups/run/")
      toast.success(t("settingsPage.backup.done", { file: data.file_name }))
    } catch (error) {
      // Les erreurs serveur (5xx) sont déjà annoncées par le client API.
      if (!(isAxiosError(error) && (error.response?.status ?? 0) >= 500)) {
        const message = isAxiosError<{ message?: string }>(error) ? error.response?.data?.message : undefined
        toast.error(message || t("settingsPage.backup.failed"))
      }
    } finally {
      setRunning(false)
      void queryClient.invalidateQueries({ queryKey: BACKUP_STATUS_KEY })
    }
  }

  const lastFailed = status?.last_run?.status === "FAILED"
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("settingsPage.backup.title")}</CardTitle>
        <CardDescription>{t("settingsPage.backup.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isPending ? (
          <p role="status" className="text-sm text-muted-foreground">{t("settingsPage.backup.loading")}</p>
        ) : isError || !status ? (
          <p role="alert" className="text-sm text-destructive">{t("settingsPage.backup.loadError")}</p>
        ) : !status.configured ? (
          <p role="alert" className="text-sm">{t("settingsPage.backup.notConfigured")}</p>
        ) : (
          <>
            <dl className="divide-y divide-border text-sm">
              <div className="flex flex-wrap justify-between gap-2 py-2">
                <dt className="text-muted-foreground">{t("settingsPage.backup.destination")}</dt>
                <dd className="min-w-0 break-all text-right font-medium">{status.destination}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2 py-2">
                <dt className="text-muted-foreground">{t("settingsPage.backup.frequency")}</dt>
                <dd className="text-right font-medium">
                  {t("settingsPage.backup.every", { count: status.interval_minutes })} · {t("settingsPage.backup.keep", { count: status.keep_days })}
                </dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2 py-2">
                <dt className="text-muted-foreground">{t("settingsPage.backup.lastSuccess")}</dt>
                <dd className="text-right font-medium">
                  {status.last_success
                    ? t("settingsPage.backup.lastSuccessValue", { date: formatDateTime(status.last_success.finished_at), size: size(status.last_success.size_bytes) })
                    : t("settingsPage.backup.never")}
                </dd>
              </div>
            </dl>
            {status.destination_kind === "local" ? (
              <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm">{t("settingsPage.backup.localOnly")}</p>
            ) : status.destination_kind === "cloud" && (
              <p className="text-sm text-muted-foreground">{t("settingsPage.backup.cloudHint")}</p>
            )}
            {lastFailed && (
              <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">
                {t("settingsPage.backup.lastError", { error: status.last_run?.error })}
              </p>
            )}
            {!status.scheduled ? (
              <p role="alert" className="text-sm">{t("settingsPage.backup.notScheduled")}</p>
            ) : isBackupStale(status) && (
              <p role="alert" className="text-sm">{t("settingsPage.backup.stale")}</p>
            )}
          </>
        )}
        <div className="flex justify-end">
          <Button type="button" variant="tonal" onClick={() => { void runNow() }} disabled={running || !status?.configured}>
            {running ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <DatabaseBackup aria-hidden="true" />}
            {running ? t("settingsPage.backup.running") : t("settingsPage.backup.run")}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
