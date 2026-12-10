import type { ProductMovement, ChartDataPoint, StockMovement } from '@/components/products/types';
import { ProductListPanel } from '@/components/products/ProductListPanel';
import { ProductAnalyticsPanel } from '@/components/products/ProductAnalyticsPanel';
import { InventoryPanel } from '@/components/products/InventoryPanel';
import { useState, useCallback, useEffect, useRef } from "react"
import { useNavigate } from "react-router-dom"
import { categoryAPI } from '@/services/api'
import { Package, Plus, BarChart3, DollarSign, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

import { Badge } from "@/components/ui/badge"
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
function getStockStatus(current_stock: number, stock_threshold: number): "rupture" | "critique" | "stock_faible" | "en_stock" {
  if (current_stock === 0) return "rupture"
  if (stock_threshold <= 0) return "en_stock"
  const ratio = current_stock / stock_threshold
  if (ratio <= 0.25) return "critique"
  if (ratio <= 0.50) return "stock_faible"
  return "en_stock"
}

const MetricCardsStats = ({ stats }: { stats: ProductStats }) => {
  return (
    <div className="ops-grid">
      <OperationsMetric label="Références" value={stats.total_produits?.toString() || "0"} icon={<Package />} />
      <OperationsMetric label="Unités en stock" value={stats.total_stock?.toString() || "0"} icon={<DollarSign />} />
      <OperationsMetric
        label="Produits en rupture"
        value={stats.total_stock_rupture?.toString() || "0"}
        note={stats.total_produits > 0 ? `${((stats.total_stock_rupture * 100) / stats.total_produits).toFixed(2)}% du catalogue` : "0%"}
        icon={<BarChart3 className="h-4 w-4" />}
      />

      {/* ✅ Carte Alertes splitée — identique au Dashboard */}
      <div className="ops-metric">
        <div className="flex items-center justify-between mb-3">
          <div>
            <p className="text-sm text-muted-foreground font-medium">Alertes Stock</p>
            <p className="text-xs text-muted-foreground">Produits sous seuil</p>
          </div>
          <AlertTriangle className="h-5 w-5 text-amber-500" />
        </div>
        <div className="grid grid-cols-2 gap-3 mt-2">
          <div className="rounded-lg border p-3 text-center">
            <p className="text-xs text-muted-foreground">Faible</p>
            <p className="text-xl font-bold text-orange-500">{stats.total_stock_faible ?? 0}</p>
          </div>
          <div className="rounded-lg border p-3 text-center">
            <p className="text-xs text-muted-foreground">Critique</p>
            <p className="text-xl font-bold text-red-500">{stats.total_stock_critique ?? 0}</p>
          </div>
        </div>
        <div className="mt-4 text-xs text-muted-foreground">Surveillance des stocks critiques</div>
      </div>
    </div>
  )
}

export default function Products() {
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
    all: "Tous",
    en_stock: "En stock",
    stock_faible: "Stock faible",
    critique: "Critique",
    rupture: "Rupture",
  }

  // ── Helpers ────────────────────────────────────────────────────────────────
  const getStatusBadge = (current_stock: number, threshold: number) => {
    switch (getStockStatus(current_stock, threshold)) {
      case "rupture":      return <Badge variant="destructive">Rupture</Badge>
      case "critique":     return <Badge className="bg-orange-600 hover:bg-orange-600 text-white">Critique</Badge>
      case "stock_faible": return <Badge variant="secondary" className="bg-warning text-warning-foreground">Stock faible</Badge>
      case "en_stock":     return <Badge variant="default" className="bg-success text-success-foreground">En stock</Badge>
    }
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
      toast({ title: "Succès", description: "Inventaire redressé avec succès." })
      getListeHisto(id_histo)
    } catch (e) {
      toast({ title: "Erreur", description: "Échec du redressement.", variant: "destructive" })
    }
  }

  const Supprimer_Inventaire = async (id_histo: number) => {
    try {
      await API.delete(`stock/historique-inventaire/${id_histo}/`)
      toast({ title: "Succès", description: "Inventaire supprimé." })
      getListeHisto()
    } catch (e) {
      toast({ title: "Erreur", description: "Échec de la suppression.", variant: "destructive" })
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
      toast({ title: "Succès", description: "PDF téléchargé." })
    } catch { toast({ title: "Erreur", description: "Échec du téléchargement.", variant: "destructive" }) }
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
      toast({ title: "Document reçu", description: "L’extraction est en attente. Vérifiez ensuite les quantités dans Traitements." })
      setShowUploadModal(false); setSelectedPdfFile(null)
      getInventaire(currentHistoriqueId) // Refetch to see OCR results
    } catch (err) {
      const e = err as { response?: { data?: { error?: string } } }
      toast({ title: "Erreur", description: e.response?.data?.error || "Échec upload.", variant: "destructive" })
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
      toast({ title: "Succès", description: "Quantités sauvegardées." })
      getInventaire(currentHistoriqueId)
    } catch { toast({ title: "Erreur", description: "Échec de la sauvegarde.", variant: "destructive" }) }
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
      toast({ title: "Succès", description: "Produit supprimé." })
      setShowDeleteModal(false)
      setProductToDelete(null)
      refetch() // ← rafraîchit la liste
    } catch (error) {
      console.error("Erreur suppression:", error)
      toast({ 
        title: "Erreur", 
        description: "Impossible de supprimer le produit.", 
        variant: "destructive" 
      })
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
    toast({ title: "Succès", description: `Catégorie "${data.name}" ${data.id ? 'modifiée' : 'créée'}.` })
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
      toast({ title: "Succès", description: "Inventaire préparé avec succès." })
      
      // On récupère l'ID du nouvel inventaire depuis la réponse du backend
      const newId = res.data?.id || res.data?.id
      
      // On rafraîchit la liste et on sélectionne le nouvel inventaire
      await getListeHisto(newId)
    } catch { toast({ title: "Erreur", description: "Échec inventaire.", variant: "destructive" }) }
  }

  const handleExportCSV = async () => {
    try {
      const res = await API.get('catalogue/products/', { params: { page_size: 100 } })
      const allProducts = res.data?.results || res.data || []
      if (allProducts.length === 0) { toast({ title: "Exportation", description: "Aucune donnée." }); return }
      const headers = ["Produit", "Catégorie", "Prix", "Quantité", "Statut"]
      const rows = allProducts.map((p: Product) => {
        const sl = { rupture: "Rupture", critique: "Critique", stock_faible: "Stock faible", en_stock: "En stock" }[getStockStatus(p.current_stock, p.stock_threshold)]
        const cat = p.category ? (categories[p.category] || "Catégorie inconnue") : "Non catégorisé"
        return [`"${p.name.replace(/"/g, '""')}"`, `"${cat}"`, p.price, p.current_stock, sl]
      })
      const csv = [headers.join(";"), ...rows.map((r: (string | number)[]) => r.join(";"))].join("\n")
      const blob = new Blob(["\ufeff" + csv], { type: 'text/csv;charset=utf-8;' })
      const now = new Date()
      const filename = `products_${String(now.getDate()).padStart(2,'0')}${String(now.getMonth()+1).padStart(2,'0')}${now.getFullYear()}.csv`
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a'); a.href = url; a.setAttribute('download', filename)
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url)
      toast({ title: "Succès", description: `${allProducts.length} produits exportés.` })
    } catch { toast({ title: "Erreur", description: "Échec export CSV.", variant: "destructive" }) }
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


  if (loading) return <div role="status" className="flex min-h-64 items-center justify-center"><p>Chargement des produits…</p></div>
  if (error) return <div role="alert" className="mx-auto my-8 max-w-md space-y-4 rounded-lg border border-red-200 bg-red-50 p-6"><h2 className="text-xl font-bold text-red-700">Produits indisponibles</h2><p>Impossible de charger les produits. Vérifiez votre connexion puis réessayez.</p><Button onClick={() => void refetch()}>Réessayer</Button></div>

  return (
    <div className="ops-page">
      <OperationsHeading section="Opérations / Catalogue" title="Produits" description="Consultez les références et préparez vos inventaires périodiques." actions={<>
          <Button variant="outline" onClick={handleAddCategory}>
            <Plus /> Nouvelle catégorie
          </Button>
          <Button variant="outline" onClick={() => setShowInventoryForm(true)}>
            Préparer un inventaire
          </Button>
          <Button onClick={handleAddProduct}><Plus /> Nouveau produit</Button>
      </>} />

      {isloadingStats ? <p role="status">Chargement des indicateurs…</p> : stats ? <MetricCardsStats stats={stats} /> : <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border p-4"><p>Indicateurs indisponibles.</p><Button variant="outline" onClick={() => { setIsLoadingStats(true); void getStats() }}>Réessayer</Button></div>}

      <Tabs defaultValue="inventory" className="space-y-6">
        <TabsList aria-label="Vues du catalogue" className="ops-tabs grid h-auto w-full grid-cols-3 gap-1 [&>button]:whitespace-normal">
          <TabsTrigger value="inventory">Catalogue</TabsTrigger>
          <TabsTrigger value="analytics">Analyses</TabsTrigger>
          <TabsTrigger value="metrics">Inventaire périodique</TabsTrigger>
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
          <DialogHeader><DialogTitle>Uploader un PDF d'inventaire</DialogTitle><DialogDescription>Sélectionnez un PDF scanné pour extraire automatiquement les quantités avec l'IA (OCR).</DialogDescription></DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="pdf-upload">Fichier PDF</Label>
              <Input id="pdf-upload" type="file" accept=".pdf" className="cursor-pointer" disabled={isUploading}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file?.type === 'application/pdf') setSelectedPdfFile(file)
                  else toast({ title: "Erreur", description: "Fichier PDF requis.", variant: "destructive" })
                }} />
              {selectedPdfFile && !isUploading && <p className="text-sm text-muted-foreground">Fichier : <strong>{selectedPdfFile.name}</strong></p>}
              
              {isUploading && (
                <div className="mt-4 space-y-3">
                  <p className="text-sm font-medium text-blue-600 flex items-center gap-2">
                    <span className="relative flex h-3 w-3">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-3 w-3 bg-blue-500"></span>
                    </span>
                    Extraction des données par OCR en cours... Veuillez patienter.
                  </p>
                  <div className="w-full bg-blue-100 rounded-full h-2.5 overflow-hidden">
                    <div className="bg-blue-600 h-2.5 rounded-full animate-pulse w-full" style={{ width: '100%', animationDuration: '2s' }}></div>
                  </div>
                  <p className="text-xs text-muted-foreground">Cette opération peut prendre jusqu'à quelques minutes selon la taille du PDF.</p>
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowUploadModal(false)} disabled={isUploading}>Annuler</Button>
            <Button onClick={handlePdfUpload} disabled={!selectedPdfFile || isUploading} className="bg-indigo-600 hover:bg-indigo-700 text-white">
              {isUploading ? "Traitement..." : "Extraire les données"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showInventoryForm} onOpenChange={setShowInventoryForm}>
        <DialogContent>
          <DialogHeader><DialogTitle>Préparer un inventaire</DialogTitle><DialogDescription>Entrez la description de l'inventaire.</DialogDescription></DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="description" className="text-right">Description</Label>
              <Input id="description" value={inventoryDescription} onChange={(e) => setInventoryDescription(e.target.value)} className="col-span-3" />
            </div>
          </div>
          <DialogFooter><Button onClick={handleSubmitInventory}>Soumettre</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
