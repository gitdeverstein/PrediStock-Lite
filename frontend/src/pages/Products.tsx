import type { ProductMovement, ChartDataPoint, StockMovement } from '@/components/products/types';
import { ProductListPanel } from '@/components/products/ProductListPanel';
import { ProductAnalyticsPanel } from '@/components/products/ProductAnalyticsPanel';
import { InventoryPanel } from '@/components/products/InventoryPanel';
import { useState, useCallback, useEffect, useRef } from "react"
import { useNavigate } from "react-router-dom"
import { categoryAPI } from '@/services/api'
import { Package, Plus, BarChart3, Boxes, AlertTriangle, LoaderCircle } from "lucide-react";
import { Trans, useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { ProductForm } from "@/components/ProductForm"
import { OperationsHeading, OperationsMetric } from "@/components/operations/OperationsUI"


import DeleteConfirmationModal from "@/components/DeleteConfirmationModal"
import { saveProduct } from "@/components/productApi"
import { useProducts, StockStatusFilter } from "@/hooks/useProducts"
import ImportModal from "@/components/ImportModal"
import { CategoryForm } from "@/components/CategoryForm"
import { parseAxiosBlobResponse, downloadAll, AxiosResponseWithBlob } from "@/utils/blobUtils"
import API from '@/lib/api-client'



import { Category, ProductStats, InventaireItem, HistoriqueInventaire } from '@/types/types'
import { toast } from '@/components/ui/use-toast'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"

type Product = {
  id: number
  product_img: string | null
  name: string
  sku: string
  description: string
  price: string
  stock_threshold: number
  current_stock: number
  unite_mesure: string
  is_active: boolean
  created_at: string
  updated_at: string
  category: number | null
  supplier: number | null
}

// ── Statut stock réel — aligné sur filter_stock_status (filters.py) ─────────
// rupture     : stock = 0
// critique    : 0 < stock <= 25% du seuil
// stock_faible: 25% < stock <= 50% du seuil
// en_stock    : stock > 50% du seuil (ou seuil = 0)
const STATUS_TONE = { rupture: "danger", critique: "danger", stock_faible: "warning", en_stock: "success" } as const

function getStockStatus(current_stock: number, stock_threshold: number): "rupture" | "critique" | "stock_faible" | "en_stock" {
  if (current_stock === 0) return "rupture"
  if (stock_threshold <= 0) return "en_stock"
  const ratio = current_stock / stock_threshold
  if (ratio <= 0.25) return "critique"
  if (ratio <= 0.50) return "stock_faible"
  return "en_stock"
}

const MetricCardsStats = ({ stats }: { stats: ProductStats }) => {
  const { t } = useTranslation()
  const share = stats.total_produits > 0 ? ((stats.total_stock_rupture * 100) / stats.total_produits).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) : "0"
  return (
    <div className="ops-grid" role="group" aria-label={t("products.metrics.label")}>
      <OperationsMetric label={t("products.metrics.references")} value={stats.total_produits?.toString() || "0"} icon={<Package />} />
      <OperationsMetric label={t("products.metrics.units")} value={stats.total_stock?.toString() || "0"} icon={<Boxes />} />
      <OperationsMetric
        label={t("products.metrics.outOfStock")}
        value={stats.total_stock_rupture?.toString() || "0"}
        note={t("products.metrics.outOfStockShare", { share })}
        icon={<BarChart3 />}
      />
      <div className="ops-metric">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm font-medium text-muted-foreground">{t("products.metrics.alertsTitle")}</p>
            <p className="text-xs text-muted-foreground">{t("products.metrics.alertsSubtitle")}</p>
          </div>
          <span aria-hidden="true" className="ops-metric-icon" data-tone="warning"><AlertTriangle /></span>
        </div>
        <dl className="grid grid-cols-2 gap-2">
          <div className="rounded-lg bg-(--md-warning-container) px-3 py-2 text-(--md-on-warning-container)">
            <dt className="text-xs font-medium">{t("products.metrics.low")}</dt>
            <dd className="ops-number">{stats.total_stock_faible ?? 0}</dd>
          </div>
          <div className="rounded-lg bg-(--md-error-container) px-3 py-2 text-(--md-on-error-container)">
            <dt className="text-xs font-medium">{t("products.metrics.critical")}</dt>
            <dd className="ops-number">{stats.total_stock_critique ?? 0}</dd>
          </div>
        </dl>
      </div>
    </div>
  )
}

export default function Products() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [currentPage, setCurrentPage] = useState(1)
  const [categories, setCategories] = useState<{ [key: number]: string }>({})
  const [searchTerm, setSearchTerm] = useState("")
  const [isloadingStats, setIsLoadingStats] = useState(true)
  const [showCategoryForm, setShowCategoryForm] = useState(false)
  const [editingCategory, setEditingCategory] = useState<Category | null>(null)
  const [analyticsSearchTerm, setAnalyticsSearchTerm] = useState("")
  const [showProductForm, setShowProductForm] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [productToDelete, setProductToDelete] = useState<Product | null>(null)
  const [showImportModal, setShowImportModal] = useState(false)

  // ── Filtres ────────────────────────────────────────────────────────────────
  const [filterCategory, setFilterCategory] = useState<string>("all")
  const [filterUnit, setFilterUnit] = useState("")
  const [filterStatus, setFilterStatus] = useState<StockStatusFilter>("all")

  const { products, loading, error, refetch, totalCount, hasNextPage, hasPreviousPage } = useProducts({
    page: currentPage,
    category: filterCategory === "all" ? undefined : filterCategory,
    unite_mesure: filterUnit || undefined,
    search: searchTerm || undefined,
    status: filterStatus,
  })

  const [stats, setStats] = useState<ProductStats | null>(null)
  const [inventaire, setInventaire] = useState<InventaireItem[]>([])
  const [currentHistoriqueId, setCurrentHistoriqueId] = useState<number | null>(null)
  const [currentHistoriqueDesc, setCurrentHistoriqueDesc] = useState("")
  const [list_histo, setList_histo] = useState<HistoriqueInventaire[]>([])
  const [showInventoryForm, setShowInventoryForm] = useState(false)
  const [inventoryDescription, setInventoryDescription] = useState("")
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false)
  const [showUploadModal, setShowUploadModal] = useState(false)
  const [selectedPdfFile, setSelectedPdfFile] = useState<File | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [isSavingInventaire, setIsSavingInventaire] = useState(false)
  const [localInventaire, setLocalInventaire] = useState<{[key: number]: number}>({})

  // ── Graphique mouvements ───────────────────────────────────────────────────
  
  const [timeRange, setTimeRange] = useState<"day" | "month" | "year">("month")
  // ✅ Données réelles depuis /stock/mouvements/chart/?range=...
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([])
  const [stockMovementsLoading, setStockMovementsLoading] = useState(true)

  // ── Revenus ────────────────────────────────────────────────────────────────
  
  const [revenueData, setRevenueData] = useState<ChartDataPoint[]>([])
  const [revenueError, setRevenueError] = useState(false)
  const [revenueLoading, setRevenueLoading] = useState(true)

  // ── Mouvements par produit ─────────────────────────────────────────────────
  
  const [productMovements, setProductMovements] = useState<ProductMovement[]>([])
  const [productMovementsLoading, setProductMovementsLoading] = useState(true)
  const isFirstMount = useRef(true)

  // ── Pagination ─────────────────────────────────────────────────────────────
  const PAGE_SIZE = 10
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))

  const getVisiblePages = () => {
    if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i + 1)
    const half = 2
    let start = Math.max(1, currentPage - half)
    let end = Math.min(totalPages, currentPage + half)
    if (currentPage <= half + 1) end = Math.min(totalPages, 5)
    if (currentPage >= totalPages - half) start = Math.max(1, totalPages - 4)
    return Array.from({ length: end - start + 1 }, (_, i) => start + i)
  }

  // Nombre de filtres actifs
  const activeFilterCount = [filterCategory !== "all", filterUnit !== "", filterStatus !== "all"].filter(Boolean).length

  const statusLabel: Record<StockStatusFilter, string> = {
    all: t("products.status.all"),
    en_stock: t("products.status.en_stock"),
    stock_faible: t("products.status.stock_faible"),
    critique: t("products.status.critique"),
    rupture: t("products.status.rupture"),
  }

  // ── Helpers ────────────────────────────────────────────────────────────────
  const getStatusBadge = (current_stock: number, threshold: number) => {
    const status = getStockStatus(current_stock, threshold)
    return <span className="ops-pill" data-tone={STATUS_TONE[status]}>{statusLabel[status]}</span>
  }

  // ── Appels API ─────────────────────────────────────────────────────────────
  const loadCategories = useCallback(async () => {
    try {
      const response = await categoryAPI.getCategories()
      if (response?.data) {
        const map = (response.data as Category[]).reduce((acc: Record<string, string>, c: Category) => {
          if (c.id) acc[c.id] = c.name; return acc
        }, {})
        setCategories(map)
      }
    } catch (e) { console.error("Erreur catégories:", e) }
  }, [])

  const getStats = useCallback(async () => {
    try {
      const res = await API.get('catalogue/products/stats/')
      setStats(res.data)
      setIsLoadingStats(false)
    } catch (e) { setStats(null); console.error('Erreur stats:', e) }
    finally { setIsLoadingStats(false) }
  }, [])

  // ✅ Données réelles — endpoint /stock/mouvements/chart/?range=...
  // Backend (views.py stock) : TruncMonth/Day/Year sur 'timestamp'
  const getStockMovements = useCallback(async (isInitial = false) => {
    if (!isInitial) setStockMovementsLoading(true)
    try {
      const response = await API.get('stock/mouvements/chart/', {
        params: { range: timeRange }
      })
      const data = response.data || []
      setStockMovements(
        Array.isArray(data)
          ? data.map((item: StockMovement) => ({
              period: item.period ?? "—",
              inbound: item.inbound ?? 0,
              outbound: item.outbound ?? 0,
              net: item.net ?? 0,
            }))
          : []
      )
    } catch (e) {
      console.error('Erreur mouvements chart:', e)
      setStockMovements([])
    } finally {
      setStockMovementsLoading(false)
    }
  }, [timeRange])

  const getRevenueData = useCallback(async () => {
    try {
      const response = await API.get('catalogue/revenues/mensuel/')
      const data = response.data || response.data?.results || response.data || []
      if (!Array.isArray(data)) throw new Error('Réponse invalide')
      setRevenueData(data)
      setRevenueError(false)
    } catch { setRevenueError(true); setRevenueData([]) }
    finally { setRevenueLoading(false) }
  }, [])

  const getProductMovements = useCallback(async (isInitial = false) => {
    if (!isInitial) setProductMovementsLoading(true)
    try {
      const response = await API.get('stock/mouvements/chart_by_product/', {
        params: { limit: 20 }
      })
      const data = response.data || []
      setProductMovements(
        Array.isArray(data)
          ? data.map((item: ProductMovement) => ({
              product: item.product ?? "Inconnu",
              inbound: item.inbound ?? 0,
              outbound: item.outbound ?? 0,
              net: item.net ?? 0,
            }))
          : []
      )
    } catch (e) {
      console.error('Erreur mouvements par produit:', e)
      setProductMovements([])
    } finally {
      setProductMovementsLoading(false)
    }
  }, [])

  const getInventaire = useCallback(async (id_histo: number | null) => {
    if (!id_histo) { setInventaire([]); setLocalInventaire({}); return }
    try {
      const response = await API.get('stock/inventaire/par_historique/', {
        params: { historique: id_histo }
      })
      const data = response.data || response.data?.results || response.data || []
      setInventaire(Array.isArray(data) ? data : [])
      setLocalInventaire({}) // Reset local edits on fetch
    } catch (e) { console.error('Erreur inventaire:', e) }
  }, [])

  useEffect(() => {
    const refresh = () => { void getInventaire(currentHistoriqueId); };
    window.addEventListener('predistock:inventory', refresh);
    return () => window.removeEventListener('predistock:inventory', refresh);
  }, [currentHistoriqueId, getInventaire]);

  const getListeHisto = useCallback(async (selectId?: number) => {
    try {
      const response = await API.get('stock/historique-inventaire/')
      const raw: unknown = response.data
      const data: HistoriqueInventaire[] = Array.isArray(raw) ? raw : (raw && typeof raw === "object" && "results" in raw && Array.isArray(raw.results) ? raw.results : [])
      setList_histo(data)
      
      if (data.length > 0) {
        // Si un ID est spécifié (ex: après création), on le sélectionne
        // Sinon on prend le premier de la liste (le plus récent grâce au backend ordering: ['-date'])
        const target = selectId ? data.find((h: HistoriqueInventaire) => h.id === selectId) || data[0] : data[0]
        
        setCurrentHistoriqueId(target.id)
        setCurrentHistoriqueDesc(target.description ?? '')
        const inventoryResponse = await API.get("stock/inventaire/par_historique/", { params: { historique: target.id } })
        setInventaire(Array.isArray(inventoryResponse.data) ? inventoryResponse.data : [])
        setLocalInventaire({})
      } else {
        setCurrentHistoriqueId(null)
        setCurrentHistoriqueDesc('')
        setInventaire([])
      }
    } catch (e) { console.error('Erreur historique:', e) }
  }, [])

  const Redresser_Inventaire = async (id_histo: number) => {
    try {
      await API.post("stock/inventaire/redresser/", { historique: id_histo })
      toast({ title: t("products.toasts.successTitle"), description: t("products.toasts.rectified") })
      getListeHisto(id_histo)
    } catch (e) {
      toast({ title: t("products.toasts.errorTitle"), description: t("products.toasts.rectifyFailed"), variant: "destructive" })
    }
  }

  const Supprimer_Inventaire = async (id_histo: number) => {
    try {
      await API.delete(`stock/historique-inventaire/${id_histo}/`)
      toast({ title: t("products.toasts.successTitle"), description: t("products.toasts.deleted") })
      getListeHisto()
    } catch (e) {
      toast({ title: t("products.toasts.errorTitle"), description: t("products.toasts.deleteFailed"), variant: "destructive" })
      throw e
    }
  }

  const Telecharger_pdf = async (historiqueId?: number, description?: string) => {
    if (!historiqueId) return
    setIsDownloadingPdf(true)
    try {
      const details = { table: "Inventaire", year: "2025", month: "", day: "", specific: historiqueId,
        titre: `Inventaire - ${description || 'Historique ' + historiqueId} - ${Date.now()}.pdf` }
      const res = (await API.post("core/pdf/dynamic/", details, { responseType: 'blob' })) as unknown as AxiosResponseWithBlob
      const parsed = await parseAxiosBlobResponse(res, details.titre)
      if (parsed.files?.length) downloadAll(parsed.files)
      toast({ title: t("products.toasts.successTitle"), description: t("products.toasts.pdfDownloaded") })
    } catch { toast({ title: t("products.toasts.errorTitle"), description: t("products.toasts.pdfFailed"), variant: "destructive" }) }
    finally { setIsDownloadingPdf(false) }
  }

  const handlePdfUpload = async () => {
    if (!selectedPdfFile || !currentHistoriqueId) return
    setIsUploading(true)
    const formData = new FormData()
    formData.append('pdf_file', selectedPdfFile)
    formData.append('historique_id', currentHistoriqueId.toString())
    try {
      const res = await API.post('core/pdf/process-pdf/', formData, { 
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 45000
      })
      if (!res.data?.job_id) throw new Error('Identifiant de traitement manquant.')
      window.dispatchEvent(new Event('predistock:jobs'))
      toast({ title: t("products.toasts.uploadReceivedTitle"), description: t("products.toasts.uploadReceived") })
      setShowUploadModal(false); setSelectedPdfFile(null)
      getInventaire(currentHistoriqueId) // Refetch to see OCR results
    } catch (err) {
      const e = err as { response?: { data?: { error?: string } } }
      toast({ title: t("products.toasts.errorTitle"), description: e.response?.data?.error || t("products.toasts.uploadFailed"), variant: "destructive" })
    } finally { setIsUploading(false) }
  }

  const handleQuantityChange = (id: number, val: string) => {
    // Remplacer virgule par point pour le parsing
    const normalizedVal = val.replace(',', '.')
    const num = parseFloat(normalizedVal)
    if (!isNaN(num)) {
      setLocalInventaire(prev => ({ ...prev, [id]: num }))
    } else if (val === '') {
      setLocalInventaire(prev => ({ ...prev, [id]: 0 }))
    }
  }

  const handleSaveInventaire = async () => {
    if (Object.keys(localInventaire).length === 0) return
    setIsSavingInventaire(true)
    try {
      const items = Object.entries(localInventaire).map(([id, qte]) => ({ id: parseInt(id), quantite_phy: qte }))
      await API.post('stock/inventaire/bulk-update/', { items })
      toast({ title: t("products.toasts.successTitle"), description: t("products.toasts.quantitiesSaved") })
      getInventaire(currentHistoriqueId)
    } catch { toast({ title: t("products.toasts.errorTitle"), description: t("products.toasts.saveFailed"), variant: "destructive" }) }
    finally { setIsSavingInventaire(false) }
  }

  const handleResetFilters = () => {
    setSearchTerm(""); setFilterCategory("all"); setFilterUnit(""); setFilterStatus("all"); setCurrentPage(1)
  }

  const handleAddProduct = () => { setEditingProduct(null); setShowProductForm(true) }
  const handleViewDetails = (id: string) => navigate(`/product/${id}`)
  const handleEditProduct = (product: Product) => { setEditingProduct(product); setShowProductForm(true) }
  const handleCloseForm = () => { setShowProductForm(false); setEditingProduct(null); refetch() }
  const handleAddCategory = () => { setEditingCategory(null); setShowCategoryForm(true) }
  const handleCloseCategoryForm = () => { setShowCategoryForm(false); setEditingCategory(null) }
  const handleDeleteClick = (product: Product) => { setProductToDelete(product); setShowDeleteModal(true) }
  const handleConfirmDelete = async () => {
    if (!productToDelete) return
    try {
      await API.delete(`catalogue/products/${productToDelete.id}/`)
      toast({ title: t("products.toasts.successTitle"), description: t("products.toasts.productDeleted") })
      setShowDeleteModal(false)
      setProductToDelete(null)
      refetch() // ← rafraîchit la liste
    } catch (error) {
      console.error("Erreur suppression:", error)
      toast({ title: t("products.toasts.errorTitle"), description: t("products.toasts.productDeleteFailed"), variant: "destructive" })
    }
  }

  const handleSubmitCategory = async (data: Category) => {
    setShowCategoryForm(false); setEditingCategory(null); refetch()
    try {
      const response = await categoryAPI.getCategories()
      if (response?.data) {
        const map = (response.data as Category[]).reduce((acc: Record<string, string>, c: Category) => {
          if (c.id) acc[c.id] = c.name; return acc
        }, {})
        setCategories(map)
      }
    } catch (e) { console.error("Erreur catégories:", e) }
    toast({ title: t("products.toasts.successTitle"), description: t(data.id ? "products.toasts.categoryUpdated" : "products.toasts.categoryCreated", { name: data.name }) })
  }

  const handleSubmitProduct = async (data: FormData | Record<string, unknown>) => {
    try { await saveProduct(data); setShowProductForm(false); setEditingProduct(null) }
    catch (e) { console.error(e) }
    finally { refetch() }
  }

  const handleSubmitInventory = async () => {
    try {
      const res = await API.post('stock/inventaire/lancer/', { description: inventoryDescription })
      setShowInventoryForm(false); setInventoryDescription(""); 
      toast({ title: t("products.toasts.successTitle"), description: t("products.toasts.inventoryPrepared") })
      
      // On récupère l'ID du nouvel inventaire depuis la réponse du backend
      const newId = res.data?.id || res.data?.id
      
      // On rafraîchit la liste et on sélectionne le nouvel inventaire
      await getListeHisto(newId)
    } catch { toast({ title: t("products.toasts.errorTitle"), description: t("products.toasts.inventoryFailed"), variant: "destructive" }) }
  }

  const handleExportCSV = async () => {
    try {
      const res = await API.get('catalogue/products/', { params: { page_size: 100 } })
      const allProducts = res.data?.results || res.data || []
      if (allProducts.length === 0) { toast({ title: t("products.toasts.exportTitle"), description: t("products.toasts.exportEmpty") }); return }
      const headers = (["product", "category", "price", "quantity", "status"] as const).map(column => t(`products.list.columns.${column}`))
      const rows = allProducts.map((p: Product) => {
        const sl = statusLabel[getStockStatus(p.current_stock, p.stock_threshold)]
        const cat = p.category ? (categories[p.category] || t("products.list.unknownCategory")) : t("products.list.uncategorized")
        return [`"${p.name.replace(/"/g, '""')}"`, `"${cat}"`, p.price, p.current_stock, sl]
      })
      const csv = [headers.join(";"), ...rows.map((r: (string | number)[]) => r.join(";"))].join("\n")
      const blob = new Blob(["\ufeff" + csv], { type: 'text/csv;charset=utf-8;' })
      const now = new Date()
      const filename = `products_${String(now.getDate()).padStart(2,'0')}${String(now.getMonth()+1).padStart(2,'0')}${now.getFullYear()}.csv`
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a'); a.href = url; a.setAttribute('download', filename)
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url)
      toast({ title: t("products.toasts.successTitle"), description: t("products.toasts.exported", { count: allProducts.length }) })
    } catch { toast({ title: t("products.toasts.errorTitle"), description: t("products.toasts.exportFailed"), variant: "destructive" }) }
  }

  const handlePreviousHistorique = () => {
    const idx = list_histo.findIndex(h => h.id === currentHistoriqueId)
    if (idx > 0) { 
      const prev = list_histo[idx - 1]
      setCurrentHistoriqueId(prev.id); setCurrentHistoriqueDesc(prev.description ?? ''); getInventaire(prev.id) 
    }
  }
  const handleNextHistorique = () => {
    const idx = list_histo.findIndex(h => h.id === currentHistoriqueId)
    if (idx !== -1 && idx < list_histo.length - 1) { 
      const next = list_histo[idx + 1]
      setCurrentHistoriqueId(next.id); setCurrentHistoriqueDesc(next.description ?? ''); getInventaire(next.id) 
    }
  }
  const currentHistoIndex = list_histo.findIndex(h => h.id === currentHistoriqueId)
  const hasPreviousHistorique = currentHistoIndex > 0
  const hasNextHistorique = currentHistoIndex !== -1 && currentHistoIndex < list_histo.length - 1

  // ── Effets ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    const init = async () => {
      // Exécuter les appels initiaux en parallèle
      await Promise.all([
        getListeHisto(),
        getStats(),
        getRevenueData(),
        getProductMovements(true),
        loadCategories(),
        getStockMovements(true) // Appel initial sans déclencher setStockMovementsLoading(true)
      ])
    }
    init()
  }, [getListeHisto, getStats, getRevenueData, getProductMovements, loadCategories, getStockMovements])

  // Re-fetch mouvements quand timeRange change (après le premier mount)
  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false
      return
    }
    getStockMovements()
  }, [timeRange, getStockMovements])


  if (loading) return <div role="status" className="flex min-h-64 items-center justify-center text-muted-foreground"><p>{t("products.loading")}</p></div>
  if (error) return <div role="alert" className="mx-auto my-8 max-w-md space-y-4 rounded-xl border border-(--md-error) bg-(--md-error-container) p-6 text-(--md-on-error-container)"><h2 className="text-title font-semibold">{t("products.loadError.title")}</h2><p>{t("products.loadError.text")}</p><Button onClick={() => void refetch()}>{t("products.loadError.retry")}</Button></div>

  return (
    <div className="ops-page">
      <OperationsHeading title={t("products.title")} description={t("products.description")} actions={<>
          <Button variant="outlined" onClick={handleAddCategory}>
            <Plus /> {t("products.actions.newCategory")}
          </Button>
          <Button variant="outlined" onClick={() => setShowInventoryForm(true)}>
            {t("products.actions.prepareInventory")}
          </Button>
          <Button onClick={handleAddProduct}><Plus /> {t("products.actions.newProduct")}</Button>
      </>} />

      {isloadingStats ? <p role="status" className="text-muted-foreground">{t("products.metrics.loading")}</p> : stats ? <MetricCardsStats stats={stats} /> : <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border p-4"><p>{t("products.metrics.unavailable")}</p><Button variant="outlined" onClick={() => { setIsLoadingStats(true); void getStats() }}>{t("products.metrics.retry")}</Button></div>}

      <Tabs defaultValue="inventory" className="space-y-6">
        <TabsList aria-label={t("products.tabs.label")} className="ops-tabs grid h-auto w-full grid-cols-3 gap-1 [&>button]:whitespace-normal">
          <TabsTrigger value="inventory">{t("products.tabs.catalogue")}</TabsTrigger>
          <TabsTrigger value="analytics">{t("products.tabs.analytics")}</TabsTrigger>
          <TabsTrigger value="metrics">{t("products.tabs.inventory")}</TabsTrigger>
        </TabsList>

        {/* ── Inventaire ── */}
        <ProductListPanel {...{ activeFilterCount, categories, currentPage, filterCategory, filterStatus, filterUnit, getStatusBadge, getVisiblePages, handleDeleteClick, handleEditProduct, handleExportCSV, handleResetFilters, handleViewDetails, hasNextPage, hasPreviousPage, products, searchTerm, setCurrentPage, setFilterCategory, setFilterStatus, setFilterUnit, setSearchTerm, setShowImportModal, statusLabel, totalCount, totalPages }} />

        {/* ── Analyses ── */}
        <ProductAnalyticsPanel {...{ analyticsSearchTerm, revenueError, revenueLoading, productMovements, productMovementsLoading, revenueData, setAnalyticsSearchTerm, setTimeRange, retryRevenue: () => { setRevenueLoading(true); void getRevenueData() }, stockMovements, stockMovementsLoading, timeRange }} />

        {/* ── Inventaire périodique ── */}
        <InventoryPanel {...{ currentHistoriqueDesc, currentHistoriqueId, handleNextHistorique, handlePreviousHistorique, handleQuantityChange, handleSaveInventaire, hasNextHistorique, hasPreviousHistorique, inventaire, isDownloadingPdf, isSavingInventaire, list_histo, localInventaire, Redresser_Inventaire, setShowUploadModal, Supprimer_Inventaire, Telecharger_pdf }} />
      </Tabs>

      {showProductForm && <ProductForm onClose={handleCloseForm} onSubmit={handleSubmitProduct} initialData={editingProduct || undefined} />}
      {showDeleteModal && productToDelete && (
        <DeleteConfirmationModal isOpen={showDeleteModal} onClose={() => { setShowDeleteModal(false); setProductToDelete(null) }} onConfirm={handleConfirmDelete} productName={productToDelete.name} />
      )}
      {showCategoryForm && <CategoryForm key={editingCategory?.id || "new"} onClose={handleCloseCategoryForm} onSubmit={handleSubmitCategory} initialData={editingCategory} />}
      {showImportModal && <ImportModal isOpen={showImportModal} onClose={() => setShowImportModal(false)} onImport={() => setShowImportModal(false)} onSuccess={() => refetch()} />}

      <Dialog open={showUploadModal} onOpenChange={setShowUploadModal}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("products.dialogs.upload.title")}</DialogTitle><DialogDescription>{t("products.dialogs.upload.description")}</DialogDescription></DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="pdf-upload">{t("products.dialogs.upload.file")}</Label>
              <Input id="pdf-upload" type="file" accept=".pdf" className="cursor-pointer" disabled={isUploading}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file?.type === 'application/pdf') setSelectedPdfFile(file)
                  else toast({ title: t("products.toasts.errorTitle"), description: t("products.toasts.pdfRequired"), variant: "destructive" })
                }} />
              {selectedPdfFile && !isUploading && <p className="text-sm text-muted-foreground"><Trans i18nKey="products.dialogs.upload.selected" values={{ name: selectedPdfFile.name }} components={{ strong: <strong className="text-foreground" /> }} /></p>}

              {isUploading && (
                <div role="status" className="mt-4 space-y-1 rounded-lg bg-(--md-primary-container) p-3 text-(--md-on-primary-container)">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                    {t("products.dialogs.upload.processing")}
                  </p>
                  <p className="text-xs">{t("products.dialogs.upload.processingNote")}</p>
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outlined" onClick={() => setShowUploadModal(false)} disabled={isUploading}>{t("products.dialogs.upload.cancel")}</Button>
            <Button onClick={handlePdfUpload} disabled={!selectedPdfFile || isUploading}>
              {isUploading ? t("products.dialogs.upload.submitting") : t("products.dialogs.upload.submit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showInventoryForm} onOpenChange={setShowInventoryForm}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("products.dialogs.prepare.title")}</DialogTitle><DialogDescription>{t("products.dialogs.prepare.description")}</DialogDescription></DialogHeader>
          <div className="grid gap-2 py-4">
            <Label htmlFor="description">{t("products.dialogs.prepare.label")}</Label>
            <Input id="description" value={inventoryDescription} onChange={(e) => setInventoryDescription(e.target.value)} />
          </div>
          <DialogFooter><Button onClick={handleSubmitInventory}>{t("products.dialogs.prepare.submit")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
