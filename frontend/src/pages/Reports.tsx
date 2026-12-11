import { API_ORIGIN } from "@/lib/api-client";
import { useState, useEffect } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import "@/operations.css"
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal"
import { FileText, Download, FolderOpen, Package, Wallet, Trash2, ChevronDown, Info } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { OperationsHeading, OperationsMetric } from "@/components/operations/OperationsUI"
import { SegmentFilter } from "@/components/achat-vente/LedgerUI"
import { formatAmount, formatDateTime, formatNumber } from "@/components/achat-vente/format"
import { GenerateReportModal } from "@/components/GenerateReportModal"
import { ReportsDetails } from "@/components/ReportsDetails"
import { reportStatus, REPORT_STATUS_TONE } from "@/components/reportStatus"
import  API  from '@/lib/api-client'
import { parseAxiosBlobResponse, downloadAll, type AxiosResponseWithBlob } from "@/utils/blobUtils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

const TH = "h-10 px-3 text-left align-middle text-xs font-medium text-muted-foreground whitespace-nowrap"
const TD = "px-3 py-3 align-middle"

// Type Report
type Report = {
  id: string
  name: string
  type?: string
  /** Table the backend built the report from (GeneratedReport.report_type). */
  report_type?: string
  category?: string
  frequency?: string
  created_at?: string
  status?: string
  description?: string
  format?: string
  size?: string
  details?: Record<string, unknown>
  file?: string
}

type Category = "all" | "stocks" | "inventory" | "users"

/** Modèles préconfigurés : `details` est envoyé tel quel au serveur ; nom et description viennent des traductions (`reportsPage.items.<id>`). */
const reportTemplates = [
  {
    id: "inventory-summary",
    category: "stocks",
    details:{
      "table":"MouvementStock",
      "year":"2025",
      "month":"",
      "day":"",
      "specific":"",
      "titre":"Liste_mouvements.pdf"
    }
  },
  {
    id: "detailed-entries-summary",
    category: "stocks",
    details:{
      "table":"MouvementStock",
      "year":"2025",
      "month":"",
      "day":"",
      "specific":"IN",
      "titre":"Liste_mouvements.pdf"
    }
  },
  {
    id: "detailed-out-summary",
    category: "stocks",
    details:{
      "table":"MouvementStock",
      "year":"2025",
      "month":"",
      "day":"",
      "specific":"OUT",
      "titre":"Liste_mouvements.pdf"
    }
  },
  {
    id: "forecast-analysis",
    category: "users",
    details:{
      "table":"Utilisateurs",
      "year":"2025",
      "month":"",
      "day":"",
      "specific":"",
      "titre":"Liste_users.pdf"
    }
  },
  {
    id: "Inventory-analysis",
    category: "inventory",
    details:{
      "table":"Inventaire",
      "year":"2025",
      "month":"",
      "day":"",
      "specific":"",
      "titre":"Inventaire"+Date.now()+".pdf"
    }
  },
  {
    id: "Inventoryin-analysis",
    category: "stocks",
    details:{
      "table":"Produits",
      "year":"2025",
      "month":"",
      "day":"",
      "specific":"",
      "titre":"produits"+Date.now()+".pdf"
    }
  },
] as const

const INITIAL_GENERATED_REPORTS: Report[] = []

/** Date lisible si le serveur renvoie une date ISO ; sinon la valeur brute (« 08/12/2026 » serait lu à l'américaine). */
const displayDate = (value: string | undefined) =>
  !value ? "—" : /^\d{4}-\d{2}-\d{2}/.test(value) ? formatDateTime(value) : value

export default function Reports() {
  const { t } = useTranslation()
  const [selectedCategory, setSelectedCategory] = useState<Category>("all")
  const [showGenerateModal, setShowGenerateModal] = useState(false)
  const [selectedReport, setSelectedReport] = useState<Report | null>(null)
  const [isDetailsOpen, setIsDetailsOpen] = useState(false)
  const [reportsList, setReportsList] = useState<Report[]>(INITIAL_GENERATED_REPORTS)
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false)
  const [reportToDelete, setReportToDelete] = useState<Report | null>(null)
  const [stats, setStats] = useState<{ total_produits?: number; total_stock_value?: number } | null>(null)

  const reportsTotalSize = reportsList.reduce((acc: number, report: Report) => {
    if (!report.size) return acc
    const numericPart = parseFloat(report.size)
    if (isNaN(numericPart)) return acc
    const isMB = report.size.toLowerCase().includes("mb")
    const isGB = report.size.toLowerCase().includes("gb")
    // Convert everything to KB for summing
    let sizeInKB = numericPart
    if (isMB) sizeInKB = numericPart * 1024
    if (isGB) sizeInKB = numericPart * 1024 * 1024
    return acc + sizeInKB
  }, 0)

  const formatSize = (kb: number) => {
    if (kb >= 1024 * 1024) return `${formatNumber(kb / (1024 * 1024), { maximumFractionDigits: 2 })} GB`
    if (kb >= 1024) return `${formatNumber(kb / 1024, { maximumFractionDigits: 2 })} MB`
    return `${formatNumber(kb, { maximumFractionDigits: 2 })} KB`
  }

  const fetchReports = async () => {
    try {
      const res = await API.get("core/generated-reports/")
      // Prise en charge du format StandardResponse { data: [...] } ou raw DRF [...]
      const data = res.data || res.data
      if (Array.isArray(data)) {
        setReportsList(data)
      }
    } catch (err) {
      console.error("Erreur lors du chargement des rapports:", err)
    }
  }


  useEffect(() => {
    let active = true
    API.get("core/generated-reports/")
      .then(({ data }) => { if (active && Array.isArray(data)) setReportsList(data) })
      .catch(err => { if (active) console.error("Erreur lors du chargement des rapports:", err) })
    API.get("catalogue/products/stats/")
      .then(({ data }) => { if (active) setStats(data) })
      .catch(err => { if (active) console.error("Erreur lors du chargement des stats:", err) })
    return () => { active = false }
  }, [])


  const Telecharger_pdf = async(details: { titre: string; table?: string; [key: string]: unknown }, format: 'pdf' | 'csv' = 'pdf') =>{
    try {
      const res = (await API.post("core/pdf/dynamic/", { ...details, format }, { responseType: 'blob' })) as unknown as AxiosResponseWithBlob;
      const filename = format === 'csv' ? details.titre.replace('.pdf', '.csv') : details.titre;
      const parsed = await parseAxiosBlobResponse(res, filename);

      if (parsed.files && parsed.files.length) {
        downloadAll(parsed.files)
      }

      // Rafraîchir la liste depuis le serveur car le rapport a été enregistré
      fetchReports()

    } catch (err) {
      console.log(err);
      toast.error(t("reportsPage.downloadFailed"))
    }
  }

  const handleViewDetails = (report: Report) =>{
    setSelectedReport(report)
    setIsDetailsOpen(true)
  }

  const handleDeleteReport = (report: Report) => {
    setReportToDelete(report)
    setIsDeleteModalOpen(true)
  }

  const confirmDelete = async () => {
    if (!reportToDelete) return
    try {
      await API.delete(`core/generated-reports/${reportToDelete.id}/`)
      setReportsList(prev => prev.filter(r => r.id !== reportToDelete.id))
      setIsDeleteModalOpen(false)
      setReportToDelete(null)
      toast.success(t("reportsPage.deleted"))
    } catch (err) {
      console.error("Erreur lors de la suppression:", err)
      toast.error(t("reportsPage.deleteFailed"))
    }
  }

  const handleDownloadHistoryReport = (report: Report) => {
    if (report.file) {
      // Si le lien est relatif, on ajoute le domaine de base
      const url = report.file.startsWith('http')
        ? report.file
        : `${API_ORIGIN}${report.file}`;
      window.open(url, '_blank');
    } else {
      console.warn("Fichier non disponible pour ce rapport.");
    }
  }

  const filteredTemplates = selectedCategory === "all"
    ? reportTemplates
    : reportTemplates.filter(template => template.category === selectedCategory)

  const handleGenerateSubmit = async (data: { type: string; format: string }) => {
    try {
      let table = "Produits";
      let specific = "";

      switch(data.type) {
        case 'inventory':
          table = 'MouvementStock';
          break;
        case 'movements':
          table = 'MouvementStock';
          break;
        case 'forecast':
          table = 'Produits'; // Fallback
          break;
        case 'alerts':
          table = 'MouvementStock';
          specific = 'OUT';
          break;
        default:
          table = 'Produits';
      }

      if (!["pdf", "csv"].includes(data.format)) throw new Error("Format de rapport non pris en charge.")
      await Telecharger_pdf({
        table,
        specific,
        titre: `Rapport_${data.type}_${Date.now()}.pdf`,
      }, data.format as "pdf" | "csv");

      setShowGenerateModal(false)
    } catch (error) {
      console.error('Erreur lors de la génération:', error)
    }
  }

  const categoryOptions = (["all", "stocks", "inventory", "users"] as const).map(value => ({ value, label: t(`reportsPage.categories.${value}`) }))

  return (
    <div className="ops-page space-y-6">
      <OperationsHeading
        title={t("reportsPage.title")}
        description={t("reportsPage.description")}
        actions={
          <Button onClick={() => setShowGenerateModal(true)}>
            <FileText aria-hidden="true" />{t("reportsPage.generate")}
          </Button>
        }
      />

      <div className="ops-grid" role="group" aria-label={t("reportsPage.metrics.label")}>
        <OperationsMetric label={t("reportsPage.metrics.generated")} value={reportsList.length}
          note={t("reportsPage.metrics.generatedNote")} icon={<FileText />} />
        <OperationsMetric label={t("reportsPage.metrics.size")} value={formatSize(reportsTotalSize)}
          note={t("reportsPage.metrics.sizeNote")} icon={<FolderOpen />} />
        <OperationsMetric label={t("reportsPage.metrics.products")} value={stats?.total_produits ?? "—"}
          note={t("reportsPage.metrics.productsNote")} icon={<Package />} />
        <OperationsMetric label={t("reportsPage.metrics.stockValue")} value={stats?.total_stock_value ? formatAmount(stats.total_stock_value) : "—"}
          note={t("reportsPage.metrics.stockValueNote")} icon={<Wallet />} />
      </div>

      <Tabs defaultValue="templates" className="space-y-4">
        <TabsList aria-label={t("reportsPage.tabs.label")} className="grid h-auto w-full grid-cols-2">
          <TabsTrigger value="templates">{t("reportsPage.tabs.templates")}</TabsTrigger>
          <TabsTrigger value="generated">{t("reportsPage.tabs.generated")}</TabsTrigger>
        </TabsList>

        <TabsContent value="templates">
          <section aria-labelledby="reports-templates" className="ops-surface space-y-4 p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 id="reports-templates" className="ops-section-title">{t("reportsPage.templates.title")}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{t("reportsPage.templates.description")}</p>
              </div>
              <SegmentFilter value={selectedCategory} onChange={setSelectedCategory} label={t("reportsPage.templates.filter")} options={categoryOptions} />
            </div>
            <ul className="grid gap-3 md:grid-cols-2">
              {filteredTemplates.map(template => {
                const name = t(`reportsPage.items.${template.id}.name`)
                return (
                  <li key={template.id} className="flex flex-col justify-between gap-4 rounded-lg border border-border p-4">
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="font-medium">{name}</h3>
                        <span className="ops-pill shrink-0" data-tone="neutral">{t(`reportsPage.categories.${template.category}`)}</span>
                      </div>
                      <p className="text-sm text-muted-foreground">{t(`reportsPage.items.${template.id}.description`)}</p>
                    </div>
                    <div className="flex justify-end">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="tonal" size="sm" aria-label={t("reportsPage.templates.generateLabel", { name })}>
                            <FileText aria-hidden="true" />{t("reportsPage.templates.generate")}<ChevronDown aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => Telecharger_pdf(template.details, 'pdf')}>
                            <FileText className="h-4 w-4" aria-hidden="true" />{t("reportsPage.templates.pdf")}
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => Telecharger_pdf(template.details, 'csv')}>
                            <FileText className="h-4 w-4" aria-hidden="true" />{t("reportsPage.templates.csv")}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        </TabsContent>

        <TabsContent value="generated">
          <section aria-labelledby="reports-generated" className="ops-surface">
            <div className="p-4">
              <h2 id="reports-generated" className="ops-section-title">{t("reportsPage.generated.title")}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t("reportsPage.generated.description")}</p>
            </div>
            {reportsList.length === 0 ? (
              <p className="border-t border-border p-6 text-center text-sm text-muted-foreground">{t("reportsPage.generated.empty")}</p>
            ) : (
              <div className="ops-ledger-scroller">
                <table className="w-full text-sm">
                  <caption className="sr-only">{t("reportsPage.generated.table")}</caption>
                  <thead className="bg-(--md-surface-container-low)">
                    <tr>
                      <th scope="col" className={TH}>{t("reportsPage.columns.id")}</th>
                      <th scope="col" className={TH}>{t("reportsPage.columns.name")}</th>
                      <th scope="col" className={TH}>{t("reportsPage.columns.type")}</th>
                      <th scope="col" className={TH}>{t("reportsPage.columns.date")}</th>
                      <th scope="col" className={`${TH} text-right`}>{t("reportsPage.columns.size")}</th>
                      <th scope="col" className={TH}>{t("reportsPage.columns.format")}</th>
                      <th scope="col" className={TH}>{t("reportsPage.columns.status")}</th>
                      <th scope="col" className={`${TH} text-right`}>{t("reportsPage.columns.actions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportsList.map((report, index) => {
                      const status = reportStatus(report.status)
                      return (
                        <tr key={report.id} className="border-t border-border">
                          <td className={`${TD} font-mono text-xs text-muted-foreground`}>{reportsList.length - index}</td>
                          <td className={`${TD} min-w-48 font-medium break-all`}>{report.name}</td>
                          <td className={`${TD} text-muted-foreground`}>{report.report_type ? t(`reportsPage.tables.${report.report_type}`, { defaultValue: report.report_type }) : "—"}</td>
                          <td className={`${TD} whitespace-nowrap text-muted-foreground`}>{displayDate(report.created_at)}</td>
                          <td className={`${TD} whitespace-nowrap text-right tabular-nums`}>{report.size || "—"}</td>
                          <td className={TD}>{report.format ? <span className="ops-pill" data-tone="neutral">{report.format}</span> : "—"}</td>
                          <td className={TD}>
                            <span className="ops-pill" data-tone={REPORT_STATUS_TONE[status]}>
                              {status === "unknown" && report.status ? report.status : t(`reportsPage.status.${status}`)}
                            </span>
                          </td>
                          <td className={`${TD} text-right`}>
                            <div className="flex justify-end gap-1">
                              <Button size="icon" variant="text" className="h-9 w-9"
                                onClick={() => handleDownloadHistoryReport(report)}
                                disabled={!report.file || status === "running"}
                                aria-label={t("reportsPage.generated.download", { name: report.name })}
                                title={t("reportsPage.generated.download", { name: report.name })}>
                                <Download aria-hidden="true" />
                              </Button>
                              <Button size="icon" variant="text" className="h-9 w-9" onClick={() => handleViewDetails(report)}
                                aria-label={t("reportsPage.generated.detailsLabel", { name: report.name })}
                                title={t("reportsPage.generated.details")}>
                                <Info aria-hidden="true" />
                              </Button>
                              <Button size="icon" variant="text" className="h-9 w-9 text-(--md-error)" onClick={() => handleDeleteReport(report)}
                                aria-label={t("reportsPage.generated.delete", { name: report.name })}
                                title={t("reportsPage.generated.delete", { name: report.name })}>
                                <Trash2 aria-hidden="true" />
                              </Button>
                            </div>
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
      </Tabs>

      <DeleteConfirmationModal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        onConfirm={confirmDelete}
        productName={reportToDelete?.name || t("reportsPage.generated.fallbackName")}
      />

      <GenerateReportModal
        open={showGenerateModal}
        onClose={() => setShowGenerateModal(false)}
        onGenerate={handleGenerateSubmit}
      />

      {isDetailsOpen && selectedReport && (
        <ReportsDetails
          report={selectedReport}
          onClose={() => setIsDetailsOpen(false)}
          isOpen={isDetailsOpen}
        />
      )}
    </div>
  )
}
