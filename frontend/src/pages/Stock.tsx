import { StockProductPanel, type MovementProductRow } from '@/components/stock/StockProductPanel';
import { StockHistoryPanel } from '@/components/stock/StockHistoryPanel';
import { StockLevelsPanel } from '@/components/stock/StockLevelsPanel';
import { StockAlertsPanel } from '@/components/stock/StockAlertsPanel';
import { StockInventoryPanel } from '@/components/stock/StockInventoryPanel';
import { inventoryStatus } from '@/lib/inventory-status';
import { isKnownMovementType } from '@/components/stock/movement';
import { useState, useEffect, useMemo, useCallback } from "react"
import { useTranslation } from "react-i18next"
import { Package, TrendingDown, DollarSign, RefreshCw } from "lucide-react";
import { stockMouvementService } from "@/services/stockMouvementService"


import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Button } from "@/components/ui/button"



import type { Product } from "@/hooks/useProducts"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { fetchAllPages, normalizeProduct } from "@/lib/pagination"
import { OperationsHeading, OperationsMetric, StockAlertsMetric } from "@/components/operations/OperationsUI"
import { useSearchParams } from "react-router-dom"
import { StockMouvementForm } from "@/components/StockMouvementForm"
import ImportModalGenerer from "@/components/ImportModalGenerer"
import API from '@/lib/api-client'


import { exportToCSV } from "@/utils/csvUtils"
import { toast } from "@/hooks/use-toast"
import { Category, StockMouvement, PDV, StockTrendPoint } from "@/types/types"


type Movement = StockMouvement & {
  produit_display_name?: string
  produit_dv_name?: string
  product_details?: NonNullable<StockMouvement['product_details']> & { id?: number }
}

function resolveProductName(mouvement: Movement, PDVs: PDV[]): string {
  // 1. Champ unifié calculé côté backend (couvre tous les cas : dv seul, parent seul, les deux)
  if (mouvement.produit_display_name) return mouvement.produit_display_name
  // 2. Nom du sous-produit (variante)
  if (mouvement.produit_dv_name) return mouvement.produit_dv_name
  // 3. Détails embarqués
  const details = mouvement.product_details
  if (details) {
    if (details.designation) return details.designation
    if (details.name) return details.name
    if (details.nom) return details.nom
  }
  if (mouvement.product_name) return mouvement.product_name
  if (mouvement.produit_nom) return mouvement.produit_nom
  // 4. Résolution par ID via liste PDV
  const produitId = mouvement.produit ?? mouvement.product ?? null
  if (produitId !== null) {
    const match = PDVs.find((p) => p.product === produitId || p.id === produitId)
    if (match) return match.designation || match.infos?.name || ""
  }
  return ""
}

// ── Statut stock aligné sur filter_stock_status (filters.py) ─────────────
// rupture     : stock = 0
// critical    : 0 < stock <= 25% du seuil
// warning     : 25% < stock <= 50% du seuil
// low         : 50% < stock <= seuil (ok dans la logique du tableau)


interface ProductStats {
  total_produits: number
  total_stock: number
  total_stock_faible: number    // 25% < stock <= 50% du seuil
  total_stock_critique: number  // 0 < stock <= 25% du seuil
  total_stock_rupture: number   // stock = 0
  total_stock_value?: number    // valeur totale du stock
}

const ITEMS_PER_PAGE = 10
const HISTORY_PER_PAGE = 20

export default function Stock() {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const view = searchParams.get('vue')
  const section = view === 'alertes' ? 'alerts' : view === 'niveaux' ? 'levels' : view === 'historique' || view === 'mouvements' ? 'movements' : 'inventory'
  const showView = (next: string) => setSearchParams(previous => {
    const params = new URLSearchParams(previous)
    if (next === 'produits') params.delete('vue')
    else params.set('vue', next)
    return params
  })
  const queryClient = useQueryClient()
  const [categories, setCategories] = useState<Category[]>([])
  const [categoriesError, setCategoriesError] = useState(false)
  const [categoriesLoading, setCategoriesLoading] = useState(true)
  const allProductsQuery = useQuery({
    queryKey: ['catalogue', 'all-products'],
    queryFn: ({ signal }) => fetchAllPages<Product>('catalogue/products/?page_size=100', signal).then(rows => rows.map(normalizeProduct)),
  })
  const products = useMemo(() => allProductsQuery.isError ? [] : allProductsQuery.data ?? [], [allProductsQuery.data, allProductsQuery.isError])
  const refetch = () => allProductsQuery.refetch()
  const alertLoading = allProductsQuery.isPending
  const alertError = allProductsQuery.isError
  const alertProducts = useMemo(() => products.flatMap(p => {
    const state = inventoryStatus(p.current_stock, p.stock_threshold)
    const status = state === 'Rupture' ? 'rupture' : state === 'Critique' ? 'critical' : state === 'Stock faible' ? 'warning' : null
    return status ? [{ ...p, status }] : []
  }), [products])
  const [searchTerm, setSearchTerm] = useState("")
  const [alertSearchTerm, setAlertSearchTerm] = useState("")
  const [stockMouvements, setStockMouvements] = useState<Movement[]>([])
  const [stockMouvementsLoading, setStockMouvementsLoading] = useState(true)
  const [stockMouvementsError, setStockMouvementsError] = useState<string | null>(null)
  const [showImportModal, setShowImportModal] = useState(false)
  const [isloadingexport] = useState(false)
  const [isLoadingPDVs, setIsLoadingPDVs] = useState(true)
  const [pdvsError, setPdvsError] = useState(false)
  const [PDVs, setPDVs] = useState<PDV[]>([])
  const [variantes, setVariantes] = useState<PDV[]>([])
  const [seuilHistorique, setSeuilHistorique] = useState<StockTrendPoint[]>([])
  const [trendError, setTrendError] = useState(false)
  const [categoryChartError, setCategoryChartError] = useState(false)
  const [trendLoading, setTrendLoading] = useState(true)
  const [categoryChartLoading, setCategoryChartLoading] = useState(true)
  const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set())
  const [showStockMouvementForm, setShowStockMouvementForm] = useState(false)
  const [selectedProduct] = useState<PDV | null>(null)
  const [mouvementSearchTerm, setMouvementSearchTerm] = useState("")
  const [stats, setStats] = useState<ProductStats | null>(null)

  // ── Pagination Alertes ───────────────────────────────────────────────────
  const [alertPage, setAlertPage] = useState({ page: 1, length: 0 })

  // ── Pagination Historique ────────────────────────────────────────────────
  const [movementPage, setMovementPage] = useState({ page: 1, length: 0 })

  const toggleRow = (id: number) => {
    setExpandedRows(prev => {
      const next = new Set(prev)
      if (next.has(id)) { next.delete(id) } else { next.add(id) }
      return next
    })
  }

  // ✅ Valeur totale : depuis stats.total_stock_value si disponible, sinon calcul local
  const valeurTotaleStock = useMemo(() => {
    if (stats?.total_stock_value != null) return stats.total_stock_value
    if (allProductsQuery.isError || !allProductsQuery.data) return null
    return allProductsQuery.data.reduce((sum, p) => sum + (parseFloat(p.price) || 0) * p.current_stock, 0)
  }, [stats, allProductsQuery.data, allProductsQuery.isError])

  // Alertes dérivées du catalogue complet, après normalisation des quantités.
  const alertItems = useMemo(() =>
    alertProducts.filter(p =>
      (p.name || '').toLowerCase().includes(alertSearchTerm.toLowerCase())
    ),
    [alertProducts, alertSearchTerm]
  )

  const totalPages = useMemo(
    () => Math.ceil(alertItems.length / ITEMS_PER_PAGE),
    [alertItems.length]
  )

  const currentPage = alertPage.length === alertItems.length ? alertPage.page : 1
  const pagedAlertItems = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE
    return alertItems.slice(start, start + ITEMS_PER_PAGE)
  }, [alertItems, currentPage])

  const goToPage = useCallback((page: number) => {
    setAlertPage({ page: Math.max(1, Math.min(page, totalPages)), length: alertItems.length })
  }, [totalPages, alertItems.length])

  const stockTrendData = useMemo(() => {
    if (seuilHistorique.length === 0) return []
    return seuilHistorique.map((entry) => ({
      month: entry.date
        ? new Date(entry.date).toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' })
        : entry.periode || "—",
      stock: entry.total_stock ?? entry.quantite ?? entry.valeur ?? 0,
    }))
  }, [seuilHistorique])

  const [categoryStockData, setCategoryStockData] = useState<{ name: string; stock: number }[]>([])

  const loadCategoryChart = () => API.get<{ category: string; stock?: number; net?: number }[]>('stock/mouvements/chart_by_category/')
    .then(({ data }) => {
      if (!Array.isArray(data)) throw new Error('Réponse de répartition invalide')
      setCategoryChartError(false)
      setCategoryStockData(data.map(item => ({ name: item.category, stock: item.stock ?? item.net ?? 0 })))
    })
    .catch(error => { console.error('Erreur chart catégorie:', error); setCategoryChartError(true); setCategoryStockData([]) })
    .finally(() => setCategoryChartLoading(false))

  const fetchCategoryChart = () => {
    setCategoryChartLoading(true)
    return loadCategoryChart()
  }

  const mouvementsByProduct = useMemo(() => {
    const map: Record<number, Movement[]> = {}
    stockMouvements.forEach(mvt => {
      const pid: number | null = mvt.produit ?? mvt.product ?? mvt.product_details?.id ?? null
      if (pid === null) return
      if (!map[pid]) map[pid] = []
      map[pid].push(mvt)
    })
    Object.values(map).forEach(list =>
      list.sort((a, b) => (b.timestamp ?? "").localeCompare(a.timestamp ?? ""))
    )
    return map
  }, [stockMouvements])

  const mouvementStatsByProduct = useMemo(() => {
    const s: Record<number, { nbEntree: number; nbSortie: number; dernierMvt: string | null; dateDernierMvt: string | null }> = {}
    stockMouvements.forEach(mvt => {
      const pid: number | null = mvt.produit ?? mvt.product ?? mvt.product_details?.id ?? null
      if (pid === null) return
      if (!s[pid]) s[pid] = { nbEntree: 0, nbSortie: 0, dernierMvt: null, dateDernierMvt: null }
      const qty = Number(mvt.quantity) || 0
      if (mvt.movement_type === 'IN' || mvt.movement_type === 'RETURN') {
        s[pid].nbEntree += qty
      } else if (mvt.movement_type === 'OUT' || mvt.movement_type === 'SCRAP') {
        s[pid].nbSortie += qty
      } else if (mvt.movement_type === 'ADJUSTMENT') {
        // Ajustement signé : positif = entrée, négatif = sortie.
        if (qty > 0) s[pid].nbEntree += qty
        else s[pid].nbSortie += -qty
      }
      // ALLOCATION : répartition entre variantes, sans effet sur le stock du produit.
      if (!s[pid].dateDernierMvt || mvt.timestamp > s[pid].dateDernierMvt!) {
        s[pid].dernierMvt = mvt.movement_type
        s[pid].dateDernierMvt = mvt.timestamp
      }
    })
    return s
  }, [stockMouvements])

  const formatCustomDate = (dateString: string) => {
    if (!dateString) return "—"
    const d = new Date(dateString)
    return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`
  }

  const formatCurrency = (value: number) =>
    value.toLocaleString('fr-MG', { maximumFractionDigits: 0 }) + ' Ar'

  const formatMvtType = (type: string | null) => {
    if (!type) return "—"
    return isKnownMovementType(type) ? t(`movements.types.${type}`) : type
  }

  const productName = (mouvement: Movement) => resolveProductName(mouvement, PDVs) || t("stock.unknownProduct")

  const getStatusBadge = (status: string) => {
    if (status === "rupture") return <span className="ops-pill" data-tone="danger">{t("stock.status.rupture")}</span>
    if (status === "critical") return <span className="ops-pill" data-tone="danger">{t("stock.status.critical")}</span>
    if (status === "warning") return <span className="ops-pill" data-tone="warning">{t("stock.status.warning")}</span>
    if (status === "low") return <span className="ops-pill" data-tone="warning">{t("stock.status.low")}</span>
    return <span className="ops-pill" data-tone="neutral">{t("stock.status.normal")}</span>
  }

  // ── Export ─────────────────────────────────────────────────────────────────
  

  const exportProductsCSV = () => {
    try {
      if (movementRows.length === 0) {
        toast({ variant: "destructive", title: t("stock.toasts.errorTitle"), description: t("stock.toasts.nothingToExport") }); return
      }
      const headers = [t("stock.csv.product"), t("stock.csv.quantity"), t("stock.csv.date"), t("stock.csv.variants")]
      const dataToExport = movementRows.map(row => ({
        designation: row.name,
        quantite: row.stock,
        date: formatCustomDate(row.createdAt ?? ""),
        variantes: row.variants.join(", ") || "—"
      }))
      const now = new Date()
      const filename = `products_stock_${String(now.getDate()).padStart(2,'0')}${String(now.getMonth()+1).padStart(2,'0')}${now.getFullYear()}.csv`
      exportToCSV(dataToExport, filename, headers, ["designation", "quantite", "date", "variantes"])
    } catch (error) {
      toast({ variant: "destructive", title: t("stock.toasts.exportErrorTitle"), description: t("stock.toasts.exportError") })
    }
  }

  const exportMovementsCSV = () => {
    try {
      if (filteredMovements.length === 0) {
        toast({ variant: "destructive", title: t("stock.toasts.errorTitle"), description: t("stock.toasts.nothingToExport") }); return
      }
      const headers = [t("stock.csv.date"), t("stock.csv.product"), t("stock.csv.type"), t("stock.csv.quantity"), t("stock.csv.reference"), t("stock.csv.reason"), t("stock.csv.author")]
      const dataToExport = filteredMovements.map(m => {
        const date = new Date(m.timestamp)
        const author = m.utilisateur_nom ? `${m.utilisateur_nom.first_name} ${m.utilisateur_nom.last_name}`.trim() : "—"
        return {
          date: `${date.toLocaleDateString()} ${date.toLocaleTimeString()}`,
          produit: productName(m),
          type: formatMvtType(m.movement_type),
          quantite: `${m.movement_type === "OUT" || m.movement_type === "SCRAP" ? "-" : "+"}${m.quantity}`,
          reference: m.reference || "—",
          raison: m.reason || "—",
          auteur: author
        }
      })
      const now = new Date()
      const filename = `mouvement_stock_${String(now.getDate()).padStart(2,'0')}${String(now.getMonth()+1).padStart(2,'0')}${now.getFullYear()}.csv`
      exportToCSV(dataToExport, filename, headers, ["date", "produit", "type", "quantite", "reference", "raison", "auteur"], ';')
    } catch (error) {
      toast({ variant: "destructive", title: t("stock.toasts.exportErrorTitle"), description: t("stock.toasts.exportError") })
    }
  }

  // ── Appels API ─────────────────────────────────────────────────────────────
  const loadCategories = () => API.get('catalogue/categories/')
    .then(res => {
      const data = Array.isArray(res.data) ? res.data : res.data?.results
      if (!Array.isArray(data)) throw new Error('Réponse catégories invalide')
      setCategories(data); setCategoriesError(false)
    })
    .catch(error => { setCategoriesError(true); console.error(error) })
    .finally(() => setCategoriesLoading(false))

  const fetchCategories = () => {
    setCategoriesLoading(true)
    return loadCategories()
  }

  // ✅ Stats depuis /catalogue/products/stats/ — même endpoint que Dashboard et Products
  const fetchStats = () => API.get<ProductStats>('catalogue/products/stats/')
    .then(res => setStats(res.data || null))
    .catch(error => { setStats(null); console.error('Erreur stats:', error) })

  const loadListePDV = useCallback(() => Promise.all([
    fetchAllPages<PDV>('catalogue/produits-dv/'),
    queryClient.fetchQuery({ queryKey: ['catalogue', 'all-products'], queryFn: ({ signal }) => fetchAllPages<Product>('catalogue/products/?page_size=100', signal).then(rows => rows.map(normalizeProduct)) }),
  ]).then(([dvs, allProducts]) => {
    const productsWithDV = new Set(dvs.map(dv => dv.product ?? (dv as PDV & { product_id?: number }).product_id))
    const formattedProducts: PDV[] = allProducts.filter(p => !productsWithDV.has(p.id)).map(p => ({
      id: p.id, product: p.id, designation: p.name, nombre: p.current_stock, date_creation: p.created_at,
      infos: { id: p.id, name: p.name, category: p.category, unite_mesure: p.unite_mesure },
    }))
    setPDVs([...dvs, ...formattedProducts]); setVariantes(dvs); setPdvsError(false)
  }).catch(error => {
    setPdvsError(true); console.error('Erreur getListePDV:', error); setPDVs([]); setVariantes([])
  }).finally(() => setIsLoadingPDVs(false)), [queryClient])

  const getListePDV = () => {
    setIsLoadingPDVs(true)
    return loadListePDV()
  }

  const loadSeuilHistorique = () => API.get('stock/historique-seuil-stock/')
    .then(res => {
      const data = res.data?.results ?? res.data
      if (!Array.isArray(data)) throw new Error('Réponse historique invalide')
      setSeuilHistorique(data); setTrendError(false)
    })
    .catch(error => { console.error(error); setTrendError(true); setSeuilHistorique([]) })
    .finally(() => setTrendLoading(false))

  const fetchSeuilHistorique = () => {
    setTrendLoading(true)
    return loadSeuilHistorique()
  }

  const loadStockMouvements = (type?: string) => {
    const params: Record<string, string> = {}
    if (type && type !== 'tout') params.movement_type = type
    return stockMouvementService.getStockMouvements(params)
      .then(response => {
        if (response.status === 'success') setStockMouvements(response.data)
        else {
          const data = response.data || response.results || response
          setStockMouvements(Array.isArray(data) ? data : [])
        }
      })
      .catch(error => {
        console.error(error)
        setStockMouvementsError('Erreur lors de la récupération des mouvements : ' + (error instanceof Error ? error.message : 'Erreur inconnue'))
      })
      .finally(() => setStockMouvementsLoading(false))
  }

  const fetchStockMouvements = (type?: string) => {
    setStockMouvementsLoading(true)
    setStockMouvementsError(null)
    return loadStockMouvements(type)
  }

  useEffect(() => {
    void loadCategories(); void fetchStats(); void loadStockMouvements()
    void loadListePDV(); void loadSeuilHistorique(); void loadCategoryChart()
  }, [loadListePDV])

  // Une ligne par produit ayant au moins un mouvement : les mouvements et leurs
  // totaux sont rattachés au produit, ses variantes sont listées à part.
  const movementRows: MovementProductRow[] = (() => {
    const term = searchTerm.toLowerCase()
    return products
      .filter(p => (mouvementsByProduct[p.id]?.length ?? 0) > 0)
      .map(p => ({
        id: p.id,
        name: p.name,
        stock: p.current_stock,
        createdAt: p.created_at ?? null,
        variants: variantes
          .filter(v => (v.product ?? (v as PDV & { product_id?: number }).product_id) === p.id)
          .map(v => v.designation)
          .filter((name): name is string => Boolean(name)),
      }))
      .filter(row => row.name.toLowerCase().includes(term) || row.variants.some(v => v.toLowerCase().includes(term)))
  })()

  const filteredMovements = stockMouvements.filter(m => {
      const name = resolveProductName(m, PDVs).toLowerCase()
      const search = mouvementSearchTerm.toLowerCase()
      const ref = (m.reference || '').toString().toLowerCase()
      const reason = (m.reason || '').toLowerCase()
      return name.includes(search) || ref.includes(search) || reason.includes(search)
    })

  // ── Pagination Historique ─────────────────────────────────────────────────
  const historyTotalPages = useMemo(
    () => Math.ceil(filteredMovements.length / HISTORY_PER_PAGE),
    [filteredMovements.length]
  )

  const historyPage = movementPage.length === filteredMovements.length ? movementPage.page : 1
  const pagedMovements = useMemo(() => {
    const start = (historyPage - 1) * HISTORY_PER_PAGE
    return filteredMovements.slice(start, start + HISTORY_PER_PAGE)
  }, [filteredMovements, historyPage])

  const goToHistoryPage = useCallback((page: number) => {
    setMovementPage({ page: Math.max(1, Math.min(page, historyTotalPages)), length: filteredMovements.length })
  }, [historyTotalPages, filteredMovements.length])

  const share = (part: number) => stats
    ? ((part * 100) / Math.max(stats.total_produits, 1)).toLocaleString('fr-FR', { maximumFractionDigits: 1 })
    : "0"
  const retryLabel = t("stock.retry")

  return (
    <div className="ops-page">
      <OperationsHeading title={t("stock.title")}
        description={t("stock.description")}
        actions={<Button variant="outlined"
          onClick={() => { void refetch(); fetchStats(); fetchCategories(); fetchStockMouvements(); getListePDV(); fetchSeuilHistorique(); fetchCategoryChart() }}>
          <RefreshCw /> {t("stock.refresh")}
        </Button>} />

      {/* ── Métriques : toutes depuis le backend, sauf la valeur en repli ── */}
      <div className="ops-grid" role="group" aria-label={t("stock.metrics.label")}>
        <OperationsMetric
          label={t("stock.metrics.categories")}
          value={categoriesError || categoriesLoading ? "—" : categories.length.toString()}
          note={stats ? t("stock.metrics.catalogueCount", { count: stats.total_produits }) : t("stock.metrics.catalogueUnavailable")}
          icon={<Package />}
        />
        <StockAlertsMetric
          low={stats?.total_stock_faible ?? "—"}
          critical={stats?.total_stock_critique ?? "—"}
          note={stats
            ? t("stock.metrics.alertsNote", { rupture: stats.total_stock_rupture, share: share(stats.total_stock_faible + stats.total_stock_critique + stats.total_stock_rupture) })
            : t("stock.metrics.alertsUnavailable")}
        />
        <OperationsMetric
          label={t("stock.metrics.outOfStock")}
          value={stats?.total_stock_rupture?.toString() ?? "—"}
          note={stats ? t("stock.metrics.outOfStockShare", { share: share(stats.total_stock_rupture) }) : t("stock.metrics.outOfStockHint")}
          icon={<TrendingDown />}
        />
        <OperationsMetric
          label={t("stock.metrics.value")}
          value={valeurTotaleStock == null ? "—" : formatCurrency(valeurTotaleStock)}
          note={valeurTotaleStock == null ? t("stock.metrics.valueUnavailable") : stats?.total_stock_value != null ? undefined : t("stock.metrics.valueComputed")}
          icon={<DollarSign />}
        />
      </div>

      <Tabs value={section} onValueChange={value => showView(value === 'alerts' ? 'alertes' : value === 'levels' ? 'niveaux' : value === 'movements' ? 'mouvements' : 'produits')} className="space-y-4">
        <TabsList aria-label={t("stock.views.label")} className="ops-tabs grid h-auto w-full grid-cols-2 gap-1 sm:grid-cols-4 [&>button]:whitespace-normal">
          <TabsTrigger value="inventory">{t("stock.views.inventory")}</TabsTrigger>
          <TabsTrigger value="movements">{t("stock.views.movements")}</TabsTrigger>
          <TabsTrigger value="levels">{t("stock.views.levels")}</TabsTrigger>
          <TabsTrigger value="alerts">{t("stock.views.alerts")}</TabsTrigger>
        </TabsList>
        <TabsContent value="inventory"><StockInventoryPanel products={products} categories={categories} loading={allProductsQuery.isPending} failed={allProductsQuery.isError} onRetry={() => void refetch()} /></TabsContent>

        {/* ── Onglet Mouvements ── */}
        <TabsContent value="movements">
          <Tabs value={view === 'historique' ? 'historique' : 'list'} onValueChange={value => showView(value === 'historique' ? 'historique' : 'mouvements')} className="space-y-4">
            <TabsList aria-label={t("stock.movementViews.label")} className="ops-tabs grid h-auto w-full max-w-lg grid-cols-2 gap-1 [&>button]:whitespace-normal">
              <TabsTrigger value="list">{t("stock.movementViews.products")}</TabsTrigger>
              <TabsTrigger value="historique">{t("stock.movementViews.history")}</TabsTrigger>
            </TabsList>

            {/* Liste PDV */}
            {pdvsError || stockMouvementsError ? <TabsContent value="list"><div role="alert" className="rounded-lg border p-6"><p>{t("stock.movementList.error")}</p><Button className="mt-3" variant="outlined" onClick={() => { void getListePDV(); void fetchStockMouvements() }}>{retryLabel}</Button></div></TabsContent> : <StockProductPanel {...{ expandedRows, exportProductsCSV, rows: movementRows, formatCustomDate, formatMvtType, isLoading: isLoadingPDVs || stockMouvementsLoading || allProductsQuery.isPending, mouvementsByProduct, mouvementStatsByProduct, searchTerm, setSearchTerm, setShowImportModal, toggleRow }} />}

            {/* Historique mouvements */}
            <StockHistoryPanel {...{ exportMovementsCSV, fetchStockMouvements, filteredMovements, formatMvtType, goToHistoryPage, historyPage, historyTotalPages, isloadingexport, mouvementSearchTerm, pagedMovements, productName, setMouvementSearchTerm, stockMouvementsError, stockMouvementsLoading }} />
          </Tabs>
        </TabsContent>

        {/* ── Onglet Niveaux ── */}
        {trendError || categoryChartError || categoriesError || pdvsError || allProductsQuery.isError ? <TabsContent value="levels"><div role="alert" className="rounded-lg border p-6"><p>{t("stock.levels.error")}</p><Button className="mt-3" variant="outlined" onClick={() => { void refetch(); void fetchCategories(); void getListePDV(); void fetchSeuilHistorique(); void fetchCategoryChart() }}>{retryLabel}</Button></div></TabsContent> : allProductsQuery.isPending || categoriesLoading || isLoadingPDVs || trendLoading || categoryChartLoading ? <TabsContent value="levels"><p role="status" className="p-6">{t("stock.levels.loading")}</p></TabsContent> : <StockLevelsPanel {...{ categories, categoryStockData, formatCurrency, PDVs, products, stockTrendData }} />}

        {/* ── Onglet Alertes ── */}
        <StockAlertsPanel {...{ alertItems, alertLoading, alertError, alertSearchTerm, currentPage, getStatusBadge, goToPage, pagedAlertItems, setAlertSearchTerm, totalPages }} onRetry={() => void refetch()} />
      </Tabs>

      {showStockMouvementForm && selectedProduct && (
        <StockMouvementForm
          onClose={() => setShowStockMouvementForm(false)}
          onSubmit={() => { setShowStockMouvementForm(false); refetch(); getListePDV(); fetchStockMouvements() }}
          initialData={{
            produit: selectedProduct.id,
            product_name: selectedProduct.designation || selectedProduct.infos?.name || "",
            quantity: 0, movement_type: 'IN', reason: '', notes: ''
          }}
        />
      )}

      {showImportModal && (
        <ImportModalGenerer
          isOpen={showImportModal}
          onClose={() => setShowImportModal(false)}
          onImport={() => { setShowImportModal(false); void refetch(); void getListePDV(); void fetchStockMouvements() }}
        />
      )}
    </div>
  )
}
