import { useEffect, useState, type ReactNode } from "react"
import { Trans, useTranslation } from "react-i18next"
import { AlertTriangle, Bell, BrainCircuit, CheckCircle2, Clock, PackageX, RefreshCw } from "lucide-react"
import { toast } from "sonner"
import "@/operations.css"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { SearchBar } from "@/components/ui/search-bar"
import { OperationsHeading, OperationsMetric, PageControls } from "@/components/operations/OperationsUI"
import { SegmentFilter } from "@/components/achat-vente/LedgerUI"
import { formatDateTime } from "@/components/achat-vente/format"
import { fetchAlerts, resolveAlert, AlertData } from "@/services/alertService"

const PAGE_SIZE = 20
const TH = "h-10 px-3 text-left align-middle text-xs font-medium text-muted-foreground whitespace-nowrap"
const TD = "px-3 py-3 align-middle"

type StatusFilter = "all" | "active" | "resolved"
type Priority = "high" | "medium" | "low" | "unknown"
type PriorityFilter = "all" | Exclude<Priority, "unknown">
const KNOWN_TYPES = ["stockout", "low_stock", "overstock", "prediction"] as const

function mapType(type_alert: string): string {
  const t = type_alert.toLowerCase();
  if (t.includes("rupture") || t === "stockout") return "stockout";
  if (t.includes("faible") || t.includes("low")) return "low_stock";
  if (t.includes("surstock") || t.includes("over")) return "overstock";
  if (t.includes("predict") || t.includes("prédict")) return "prediction";
  return type_alert;
}

function mapPriority(priorite: string): Priority {
  const p = priorite.toLowerCase();
  if (p.includes("high") || p.includes("haute") || p.includes("critique")) return "high";
  if (p.includes("medium") || p.includes("moyen")) return "medium";
  if (p.includes("low") || p.includes("faible") || p.includes("secondaire")) return "low";
  return "unknown";
}

const PRIORITY_TONE: Record<Priority, string> = { high: "danger", medium: "warning", low: "neutral", unknown: "neutral" }
const TYPE_ICON: Record<string, ReactNode> = {
  stockout: <PackageX className="h-4 w-4 text-(--md-error)" aria-hidden="true" />,
  low_stock: <Clock className="h-4 w-4 text-(--md-warning)" aria-hidden="true" />,
  overstock: <AlertTriangle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />,
  prediction: <BrainCircuit className="h-4 w-4 text-(--md-prediction)" aria-hidden="true" />,
}

export default function Alerts() {
  const { t } = useTranslation()
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all")
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>("all")
  const [searchTerm, setSearchTerm] = useState("")
  const [currentPage, setCurrentPage] = useState(1)
  const [alerts, setAlerts] = useState<AlertData[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    fetchAlerts()
      .then(data => { if (active) { setAlerts(data); setError(false) } })
      .catch(() => { if (active) setError(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [attempt])

  const handleResolveAlert = async (id: string) => {
    try {
      await resolveAlert(id)
      setAlerts(prev => prev.map(a => a.id === id ? { ...a, est_resolu: true } : a))
      toast.success(t("alertsPage.resolved"))
    } catch (err) {
      console.error(err)
      toast.error(t("alertsPage.resolveFailed"))
    }
  }

  const rows = alerts.map(alert => ({
    ...alert,
    type: mapType(alert.type_alert),
    priority: mapPriority(alert.priorite),
    status: alert.est_resolu ? "resolved" as const : "active" as const,
  }))

  const searchLower = searchTerm.toLowerCase()
  const filteredAlerts = rows.filter(alert =>
    (statusFilter === "all" || alert.status === statusFilter) &&
    (priorityFilter === "all" || alert.priority === priorityFilter) &&
    (searchTerm === "" || alert.product.toLowerCase().includes(searchLower) || alert.sku_alert.toLowerCase().includes(searchLower))
  )
  const totalPages = Math.ceil(filteredAlerts.length / PAGE_SIZE)
  const page = Math.min(currentPage, Math.max(totalPages, 1))
  const paginated = filteredAlerts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const typeLabel = (type: string) =>
    (KNOWN_TYPES as readonly string[]).includes(type) ? t(`alertsPage.types.${type}`) : type.replace(/_/g, " ")

  const statusOptions = (["all", "active", "resolved"] as const).map(value => ({ value, label: t(`alertsPage.filters.${value}`) }))

  return (
    <div className="ops-page space-y-6">
      <OperationsHeading title={t("alertsPage.title")} description={t("alertsPage.description")} />

      <div className="ops-grid" role="group" aria-label={t("alertsPage.metrics.label")}>
        <OperationsMetric label={t("alertsPage.metrics.active")} value={rows.filter(a => a.status === "active").length}
          note={t("alertsPage.metrics.activeNote")} icon={<Bell />} />
        <OperationsMetric label={t("alertsPage.metrics.critical")} value={rows.filter(a => a.status === "active" && a.priority === "high").length}
          note={t("alertsPage.metrics.criticalNote")} icon={<AlertTriangle />} />
        <OperationsMetric label={t("alertsPage.metrics.resolved")} value={rows.filter(a => a.status === "resolved").length}
          note={t("alertsPage.metrics.resolvedNote")} icon={<CheckCircle2 />} />
        <OperationsMetric label={t("alertsPage.metrics.predictions")} value={rows.filter(a => a.type === "prediction").length}
          note={t("alertsPage.metrics.predictionsNote")} icon={<BrainCircuit />} />
      </div>

      <div className="flex flex-col items-stretch justify-between gap-3 lg:flex-row lg:items-center">
        <SegmentFilter value={statusFilter} onChange={value => { setStatusFilter(value); setCurrentPage(1) }}
          label={t("alertsPage.filters.status")} options={statusOptions} />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <Label htmlFor="alerts-priority" className="shrink-0 text-sm text-muted-foreground">{t("alertsPage.filters.priority")}</Label>
            <NativeSelect id="alerts-priority" value={priorityFilter} className="sm:w-48"
              onChange={event => { setPriorityFilter(event.target.value as PriorityFilter); setCurrentPage(1) }}>
              <option value="all">{t("alertsPage.filters.priorityAll")}</option>
              <option value="high">{t("alertsPage.priority.high")}</option>
              <option value="medium">{t("alertsPage.priority.medium")}</option>
              <option value="low">{t("alertsPage.priority.low")}</option>
            </NativeSelect>
          </div>
          <SearchBar label={t("alertsPage.search")} placeholder={t("alertsPage.searchPlaceholder")} value={searchTerm}
            onValueChange={value => { setSearchTerm(value); setCurrentPage(1) }} className="w-full sm:w-72" />
        </div>
      </div>

      <div className="ops-surface">
        {loading ? (
          <p role="status" className="p-6 text-sm text-muted-foreground">{t("alertsPage.loading")}</p>
        ) : error ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 p-6 text-sm">
            <p>{t("alertsPage.loadError")}</p>
            <Button variant="outlined" onClick={() => { setLoading(true); setAttempt(n => n + 1) }}>
              <RefreshCw aria-hidden="true" />{t("alertsPage.retry")}
            </Button>
          </div>
        ) : filteredAlerts.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">{t("alertsPage.empty")}</p>
        ) : (
          <div className="ops-ledger-scroller">
            <table className="w-full text-sm">
              <caption className="sr-only">{t("alertsPage.table")}</caption>
              <thead className="bg-(--md-surface-container-low)">
                <tr>
                  <th scope="col" className={TH}>{t("alertsPage.columns.type")}</th>
                  <th scope="col" className={TH}>{t("alertsPage.columns.product")}</th>
                  <th scope="col" className={TH}>{t("alertsPage.columns.message")}</th>
                  <th scope="col" className={TH}>{t("alertsPage.columns.priority")}</th>
                  <th scope="col" className={TH}>{t("alertsPage.columns.date")}</th>
                  <th scope="col" className={TH}>{t("alertsPage.columns.status")}</th>
                  <th scope="col" className={`${TH} text-right`}>{t("alertsPage.columns.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {paginated.map(alert => (
                  <tr key={alert.id} className="border-t border-border">
                    <td className={TD}>
                      <span className="flex items-center gap-2 whitespace-nowrap">
                        {TYPE_ICON[alert.type] ?? <Bell className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
                        {typeLabel(alert.type)}
                      </span>
                    </td>
                    <td className={TD}>
                      <p className="font-medium">{alert.product}</p>
                      {alert.sku_alert && <p className="font-mono text-xs text-muted-foreground">{alert.sku_alert}</p>}
                    </td>
                    <td className={`${TD} min-w-56`}>{alert.message}</td>
                    <td className={TD}>
                      <span className="ops-pill" data-tone={PRIORITY_TONE[alert.priority]}>{t(`alertsPage.priority.${alert.priority}`)}</span>
                    </td>
                    <td className={`${TD} whitespace-nowrap text-muted-foreground`}>{formatDateTime(alert.creer_le)}</td>
                    <td className={TD}>
                      <span className="ops-pill" data-tone={alert.status === "active" ? "warning" : "success"}>{t(`alertsPage.status.${alert.status}`)}</span>
                    </td>
                    <td className={`${TD} text-right`}>
                      {alert.status === "active" ? (
                        <Button size="sm" variant="outlined" onClick={() => void handleResolveAlert(alert.id)}
                          aria-label={t("alertsPage.resolveLabel", { product: alert.product })}>
                          <CheckCircle2 aria-hidden="true" />{t("alertsPage.resolve")}
                        </Button>
                      ) : (
                        <span className="text-muted-foreground">{t("alertsPage.noAction")}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && !error && filteredAlerts.length > 0 && (
          <div className="px-4 pb-4">
            <PageControls page={page} totalPages={totalPages} onPageChange={setCurrentPage} label={t("ledger.pagination")}
              summary={<Trans i18nKey="ledger.summary" count={filteredAlerts.length}
                values={{ page, total: Math.max(totalPages, 1), count: filteredAlerts.length }}
                components={{ strong: <span className="font-medium text-foreground" /> }} />} />
          </div>
        )}
      </div>
    </div>
  );
}
