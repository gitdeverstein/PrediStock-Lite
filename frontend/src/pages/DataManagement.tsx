import { API_ORIGIN } from "@/lib/api-client";
import { jobFetch } from "@/services/jobService";
import { apiFetch } from "@/lib/api-client";
import { useState, useEffect, useCallback, useRef } from "react"
import { useTranslation } from "react-i18next"
import { AlertCircle, Clock, Database, Download, HardDrive, Loader2, RefreshCw } from "lucide-react"
import "@/operations.css"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { OperationsHeading, OperationsMetric } from "@/components/operations/OperationsUI"
import { formatDateTime } from "@/components/achat-vente/format"
import recommendationService from "@/services/recommendationService"
import { toast } from "@/components/ui/use-toast"
import { Product } from "@/types/types"

const TH = "h-10 px-3 text-left align-middle text-xs font-medium text-muted-foreground whitespace-nowrap"
const TD = "px-3 py-3 align-middle"
const KNOWN_TARGETS = ["supplier", "produit", "categorie", "generer"] as const

type ImportState = "DONE" | "PENDING" | "SYNC" | "ERROR" | "unknown"
const STATE_TONE: Record<ImportState, string> = { DONE: "success", PENDING: "neutral", SYNC: "warning", ERROR: "danger", unknown: "neutral" }

/** Statuts renvoyés par le serveur → état affiché. */
function importState(status: string): ImportState {
  switch (status.toUpperCase()) {
    case "DONE": return "DONE"
    case "PENDING": return "PENDING"
    case "SYNC": case "RUNNING": case "PROCESSING": return "SYNC"
    case "FAILED": case "ERR": case "ERROR": return "ERROR"
    default: return "unknown"
  }
}

interface DataImport {
  id: number;
  name: string;
  status: string;
  target_table: string;
  file_type: string;
  file_size: number;
  update_table: boolean;
  uploaded_at: string;
}

export default function GestionDonnees() {
  const { t, i18n } = useTranslation()
  const [dataSources, setDataSources] = useState<DataImport[]>([])
  const [loading, setLoading] = useState(true)
  const isFirstMount = useRef(true)

  // Filtrer les données selon leur statut
  const pendingSources = dataSources.filter(source =>
    source.status.toUpperCase() === "PENDING"
  )
  const historySources = dataSources.filter(source =>
    ["DONE", "ERR", "FAILED"].includes(source.status.toUpperCase())
  )

  const locale = i18n.resolvedLanguage ?? "fr"
  const formatSize = (bytes: number, unit: "kilobyte" | "megabyte") =>
    new Intl.NumberFormat(locale, { style: "unit", unit, maximumFractionDigits: 2, minimumFractionDigits: 2 })
      .format(bytes / (unit === "kilobyte" ? 1024 : 1024 * 1024))

  const getSourceDescription = (target_table: string): string =>
    (KNOWN_TARGETS as readonly string[]).includes(target_table)
      ? t(`dataPage.targets.${target_table}`)
      : t("dataPage.targets.other", { name: target_table })

  const fetchDataSources = useCallback(async (isInitial = false) => {
    if (!isInitial) setLoading(true)
    try {
      const response = await apiFetch(`${API_ORIGIN}/api/forecasting/data-import/`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`,
          'Content-Type': 'application/json'
        }
      })

      if (!response.ok) {
        throw new Error('Erreur lors de la récupération des données')
      }

      const data = await response.json()
      const items = data.data ?? data.results ?? data ?? []
      setDataSources(items)
    } catch (error) {
      console.error('Erreur:', error)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false
      fetchDataSources(true)
      return
    }
    fetchDataSources()
  }, [fetchDataSources])

  const fail = (description: string) => toast({ title: t("dataPage.errorTitle"), description, variant: "destructive" })

  const exportToCSV = <T extends Record<string, unknown>>(data: T[], filename: string, separator: string = ";") => {
    if (data.length === 0) {
      fail(t("dataPage.nothingToExport"))
      return
    }

    const headers = Object.keys(data[0])
    const csvRows = [
      headers.join(separator),
      ...data.map(row =>
        headers.map(header => {
          const val = row[header] === null || row[header] === undefined ? "" : row[header]
          // Échapper les guillemets et gérer les retours à la ligne
          const escaped = String(val).replace(/"/g, '""')
          return `"${escaped}"`
        }).join(separator)
      )
    ]

    const csvString = csvRows.join("\n")
    const blob = new Blob([csvString], { type: "text/csv;charset=utf-8;" })
    const link = document.createElement("a")
    if (link.download !== undefined) {
      const url = URL.createObjectURL(blob)
      link.setAttribute("href", url)
      link.setAttribute("download", filename)
      link.style.visibility = "hidden"
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
    }
  }

  const stamp = () => new Date().toLocaleDateString("fr-FR").replace(/\//g, "-")

  const handleExportDataSources = () => {
    const exportData = dataSources.map(source => ({
      [t("dataPage.csv.id")]: source.id,
      [t("dataPage.csv.name")]: source.name,
      [t("dataPage.csv.status")]: source.status,
      [t("dataPage.csv.table")]: source.target_table,
      [t("dataPage.csv.type")]: source.file_type,
      [t("dataPage.csv.size")]: formatSize(source.file_size, "kilobyte"),
      [t("dataPage.csv.date")]: new Date(source.uploaded_at).toLocaleString(locale)
    }))
    exportToCSV(exportData, `export_sources_donnees_${stamp()}.csv`)
  }

  const handleExportInventory = async () => {
    try {
      const response = await apiFetch(`${API_ORIGIN}/api/catalogue/products/`, {
        headers: {
          "Authorization": `Bearer ${localStorage.getItem("token")}`
        }
      })
      if (response.ok) {
        const data = await response.json()
        const items = data.data ?? data.results ?? data ?? []
        const exportData = items.map((p: Product) => ({
          [t("dataPage.csv.name")]: p.name,
          [t("dataPage.csv.sku")]: p.sku,
          [t("dataPage.csv.price")]: p.price,
          [t("dataPage.csv.stock")]: p.current_stock,
          [t("dataPage.csv.threshold")]: p.stock_threshold,
          [t("dataPage.csv.status")]: p.is_active ? t("dataPage.csv.active") : t("dataPage.csv.inactive")
        }))
        exportToCSV(exportData, `inventaire_export_${stamp()}.csv`)
      } else {
        fail(t("dataPage.errors.inventory"))
      }
    } catch (error) {
      console.error("Erreur export inventaire:", error)
      fail(t("dataPage.errors.exportFailed"))
    }
  }

  const handleExportSales = async () => {
    try {
      const response = await apiFetch(`${API_ORIGIN}/api/catalogue/revenues/mensuel/`, {
        headers: {
          "Authorization": `Bearer ${localStorage.getItem("token")}`
        }
      })
      if (response.ok) {
        const data = await response.json()
        const items = data.data ?? data.results ?? data ?? []
        exportToCSV(items, `historique_ventes_${stamp()}.csv`)
      } else {
        fail(t("dataPage.errors.sales"))
      }
    } catch (error) {
      console.error("Erreur export ventes:", error)
      fail(t("dataPage.errors.exportFailed"))
    }
  }

  const handleExportMovements = async () => {
    try {
      const response = await apiFetch(`${API_ORIGIN}/api/stock/mouvements/`, {
        headers: {
          "Authorization": `Bearer ${localStorage.getItem("token")}`
        }
      })
      if (response.ok) {
        const data = await response.json()
        const items = data.data ?? data.results ?? data ?? []
        exportToCSV(items, `mouvements_stock_${stamp()}.csv`)
      } else {
        fail(t("dataPage.errors.movements"))
      }
    } catch (error) {
      console.error("Erreur export mouvements:", error)
      fail(t("dataPage.errors.exportFailed"))
    }
  }

  const handleExportForecasts = async () => {
    try {
      const preds = await recommendationService.getPredictions()
      if (preds && preds.length > 0) {
        const exportData = preds.map(p => ({
          [t("dataPage.csv.product")]: p.product_name || t("dataPage.csv.productId", { id: p.product }),
          [t("dataPage.csv.date")]: new Date(p.date_prediction).toLocaleDateString(locale),
          [t("dataPage.csv.forecastStock")]: p.stock_prevu?.toFixed(2),
          [t("dataPage.csv.forecastImport")]: p.import_qty?.toFixed(2),
          [t("dataPage.csv.forecastExport")]: p.export_qty?.toFixed(2),
          [t("dataPage.csv.stockout")]: p.rupture ? t("dataPage.csv.yes") : t("dataPage.csv.no"),
          [t("dataPage.csv.model")]: p.modele_utilise
        }))
        exportToCSV(exportData, `previsions_export_${stamp()}.csv`)
      } else {
        fail(t("dataPage.errors.forecasts"))
      }
    } catch (error) {
      console.error("Erreur export prévisions:", error)
      fail(t("dataPage.errors.exportFailed"))
    }
  }

  const handleSync = async (sourceId: number) => {
    try {
      // Mettre à jour le statut en "SYNC" (matching backend status)
      setDataSources(prev =>
        prev.map(src =>
          src.id === sourceId ? { ...src, status: "SYNC" } : src
        )
      )

      // Appeler l'API pour lancer l'ETL
      const response = await jobFetch(`${API_ORIGIN}/api/forecasting/execution-pipeline/run-etl/`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          data_id: sourceId,
          update: 1
        })
      })

      if (!response.ok) {
        throw new Error('Erreur lors du lancement de l\'ETL')
      }

      await response.json()

      // Rafraîchir les données
      fetchDataSources()
    } catch (error) {
      console.error('Erreur:', error)
      // En cas d'erreur, mettre le statut en erreur
      setDataSources(prev =>
        prev.map(src =>
          src.id === sourceId ? { ...src, status: "FAILED" } : src
        )
      )
    }
  }

  const totalBytes = dataSources.reduce((acc, source) => acc + source.file_size, 0)
  const lastImport = dataSources.reduce<string | null>((latest, source) =>
    !latest || new Date(source.uploaded_at) > new Date(latest) ? source.uploaded_at : latest, null)
  const failedCount = historySources.filter(source => importState(source.status) === "ERROR").length

  const statusPill = (status: string) => {
    const state = importState(status)
    return <span className="ops-pill" data-tone={STATE_TONE[state]}>{t(`dataPage.states.${state}`)}</span>
  }

  const loadingRow = (
    <p role="status" className="flex items-center gap-2 border-t border-border p-6 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />{t("dataPage.loading")}
    </p>
  )

  return (
    <div className="ops-page space-y-6">
      <OperationsHeading
        title={t("dataPage.title")}
        description={t("dataPage.description")}
        actions={
          <Button variant="outlined" onClick={handleExportDataSources} disabled={dataSources.length === 0}>
            <Download aria-hidden="true" />{t("dataPage.exportSources")}
          </Button>
        }
      />

      <div className="ops-grid" role="group" aria-label={t("dataPage.metrics.label")}>
        <OperationsMetric label={t("dataPage.metrics.volume")} value={formatSize(totalBytes, "megabyte")}
          note={t("dataPage.metrics.volumeNote", { count: dataSources.length })} icon={<HardDrive />} />
        <OperationsMetric label={t("dataPage.metrics.pending")} value={pendingSources.length}
          note={t("dataPage.metrics.pendingNote")} icon={<RefreshCw />} />
        <OperationsMetric label={t("dataPage.metrics.lastImport")}
          value={<span className="text-base">{lastImport ? formatDateTime(lastImport) : t("dataPage.metrics.lastImportNone")}</span>} icon={<Clock />} />
        <OperationsMetric label={t("dataPage.metrics.failed")} value={failedCount}
          note={t("dataPage.metrics.failedNote")} icon={<AlertCircle />} />
      </div>

      <Tabs defaultValue="sources" className="space-y-4">
        <TabsList aria-label={t("dataPage.tabs.label")} className="grid h-auto w-full grid-cols-3">
          <TabsTrigger value="sources">{t("dataPage.tabs.sources")}</TabsTrigger>
          <TabsTrigger value="imports">{t("dataPage.tabs.history")}</TabsTrigger>
          <TabsTrigger value="exports">{t("dataPage.tabs.exports")}</TabsTrigger>
        </TabsList>

        <TabsContent value="sources">
          <section aria-labelledby="data-pending" className="ops-surface">
            <div className="p-4">
              <h2 id="data-pending" className="ops-section-title">{t("dataPage.sources.title")}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t("dataPage.sources.description")}</p>
            </div>
            {loading ? loadingRow : pendingSources.length === 0 ? (
              <p className="border-t border-border p-6 text-center text-sm text-muted-foreground">{t("dataPage.sources.empty")}</p>
            ) : (
              <div className="ops-ledger-scroller">
                <table className="w-full text-sm">
                  <caption className="sr-only">{t("dataPage.sources.table")}</caption>
                  <thead className="bg-(--md-surface-container-low)">
                    <tr>
                      <th scope="col" className={TH}>{t("dataPage.columns.source")}</th>
                      <th scope="col" className={TH}>{t("dataPage.columns.status")}</th>
                      <th scope="col" className={TH}>{t("dataPage.columns.date")}</th>
                      <th scope="col" className={`${TH} text-right`}>{t("dataPage.columns.size")}</th>
                      <th scope="col" className={`${TH} text-right`}><span className="sr-only">{t("dataPage.sources.sync")}</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingSources.map(source => {
                      const syncing = importState(source.status) === "SYNC"
                      const label = getSourceDescription(source.target_table)
                      return (
                        <tr key={source.id} className="border-t border-border">
                          <td className={TD}>
                            <p className="font-medium">{label}</p>
                            <p className="text-xs text-muted-foreground">{source.name}</p>
                          </td>
                          <td className={TD}>{statusPill(source.status)}</td>
                          <td className={`${TD} whitespace-nowrap text-muted-foreground`}>{formatDateTime(source.uploaded_at)}</td>
                          <td className={`${TD} whitespace-nowrap text-right tabular-nums`}>{formatSize(source.file_size, "kilobyte")}</td>
                          <td className={`${TD} text-right`}>
                            <Button size="sm" variant="outlined" onClick={() => handleSync(source.id)} disabled={syncing}
                              aria-label={t("dataPage.sources.syncLabel", { name: source.name || label })}>
                              {syncing
                                ? <><Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />{t("dataPage.sources.syncing")}</>
                                : <><RefreshCw aria-hidden="true" />{t("dataPage.sources.sync")}</>}
                            </Button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </TabsContent>

        <TabsContent value="imports">
          <section aria-labelledby="data-history" className="ops-surface">
            <div className="p-4">
              <h2 id="data-history" className="ops-section-title">{t("dataPage.history.title")}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t("dataPage.history.description")}</p>
            </div>
            {loading ? loadingRow : historySources.length === 0 ? (
              <p className="border-t border-border p-6 text-center text-sm text-muted-foreground">{t("dataPage.history.empty")}</p>
            ) : (
              <div className="ops-ledger-scroller">
                <table className="w-full text-sm">
                  <caption className="sr-only">{t("dataPage.history.table")}</caption>
                  <thead className="bg-(--md-surface-container-low)">
                    <tr>
                      <th scope="col" className={TH}>{t("dataPage.columns.id")}</th>
                      <th scope="col" className={TH}>{t("dataPage.columns.file")}</th>
                      <th scope="col" className={TH}>{t("dataPage.columns.status")}</th>
                      <th scope="col" className={TH}>{t("dataPage.columns.date")}</th>
                      <th scope="col" className={`${TH} text-right`}>{t("dataPage.columns.size")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historySources.map(source => (
                      <tr key={source.id} className="border-t border-border">
                        <td className={`${TD} font-mono text-xs text-muted-foreground`}>{source.id}</td>
                        <td className={TD}>
                          <p className="font-medium">{source.name}</p>
                          <p className="text-xs text-muted-foreground">{getSourceDescription(source.target_table)}</p>
                        </td>
                        <td className={TD}>{statusPill(source.status)}</td>
                        <td className={`${TD} whitespace-nowrap text-muted-foreground`}>{formatDateTime(source.uploaded_at)}</td>
                        <td className={`${TD} whitespace-nowrap text-right tabular-nums`}>{formatSize(source.file_size, "kilobyte")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </TabsContent>

        <TabsContent value="exports">
          <section aria-labelledby="data-exports" className="ops-surface space-y-4 p-4">
            <div>
              <h2 id="data-exports" className="ops-section-title">{t("dataPage.exports.title")}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t("dataPage.exports.description")}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Button variant="outlined" className="justify-start" onClick={handleExportInventory}>
                <Database aria-hidden="true" />{t("dataPage.exports.inventory")}
              </Button>
              <Button variant="outlined" className="justify-start" onClick={handleExportSales}>
                <Download aria-hidden="true" />{t("dataPage.exports.sales")}
              </Button>
              <Button variant="outlined" className="justify-start" onClick={handleExportForecasts}>
                <Download aria-hidden="true" />{t("dataPage.exports.forecasts")}
              </Button>
              <Button variant="outlined" className="justify-start" onClick={handleExportMovements}>
                <Download aria-hidden="true" />{t("dataPage.exports.movements")}
              </Button>
            </div>
          </section>
        </TabsContent>
      </Tabs>
    </div>
  )
}
