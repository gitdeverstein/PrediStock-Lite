import { RecentMovements, type RecentMovement } from "@/components/operations/RecentMovements"
import { Package, AlertTriangle, Wallet, RefreshCw, ChevronLeft, ChevronRight, ArrowRight, ListChecks } from "lucide-react"
import { OperationsHeading, OperationsMetric } from "@/components/operations/OperationsUI"
import { LineChart } from "@/components/charts/LineChart"
import { BarChart } from "@/components/charts/BarChart"
import { useState, useCallback, useMemo } from "react"
import { useQuery } from "@tanstack/react-query"
import { fetchAllPages, normalizeProduct } from "@/lib/pagination"
import { Link } from "react-router-dom"
import axios from "@/lib/api-client"
import { CriticalProduct } from "@/types/product"
import { toast } from "@/components/ui/use-toast"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { DashboardSkeleton } from "@/components/SkeletonLoader"

interface ProductData {
  id: number
  name: string
  current_stock: number
  stock_threshold: number
  price?: string
  product_img?: string
  category?: string
  category_name?: string
}

// MODIF : ajout total_stock_critique et total_stock_faible séparés
interface DashboardStats {
  total_produits: number
  total_stock_value: number
  total_stock_faible: number    // 25% < stock <= 50% du seuil
  total_stock_critique: number  // 0 < stock <= 25% du seuil
  total_stock_rupture: number   // stock = 0
}

interface RevenueItem {
  month: string
  actual: number
  predicted?: number
  [key: string]: string | number | undefined
}

interface StockData {
  product: string
  current: number
  critical: number
}

interface CategoryStockData {
  category: string
  stock: number
}

const ITEMS_PER_PAGE = 10

// MODIF : calculateStatus aligné sur la nouvelle logique à 4 niveaux
// critique    : 0 < stock <= 25% du seuil
// warning     : 25% < stock <= 50% du seuil  (stock faible)
// low         : 50% < stock <= 75% du seuil
// ok          : 75% < stock <= 100% du seuil
// good        : stock > seuil
function calculateStatus(current: number, threshold: number): CriticalProduct['status'] {
  if (current === 0) return "critical"
  if (threshold <= 0) return "good"
  const ratio = current / threshold
  if (ratio <= 0.25) return "critical"
  if (ratio <= 0.50) return "warning"
  if (ratio <= 0.75) return "low"
  if (ratio <= 1.00) return "ok"
  return "good"
}

export default function Dashboard() {
  const statsQuery = useQuery({
    queryKey: ['dashboard', 'stats'],
    queryFn: async ({ signal }) => (await axios.get<DashboardStats>('catalogue/products/stats/', { signal })).data,
  })
  const revenuesQuery = useQuery({
    queryKey: ['dashboard', 'revenues'],
    queryFn: async ({ signal }) => {
      const { data } = await axios.get<RevenueItem[]>('catalogue/revenues/mensuel/', { signal })
      if (!Array.isArray(data)) throw new Error('Réponse des revenus invalide.')
      return data
    },
  })
  const productsQuery = useQuery({
    queryKey: ['catalogue', 'all-products'],
    queryFn: ({ signal }) => fetchAllPages<ProductData>('catalogue/products/?page_size=100', signal).then(rows => rows.map(normalizeProduct)),
  })
  const movementsQuery = useQuery({
    queryKey: ['dashboard', 'recent-movements'],
    queryFn: async ({ signal }) => {
      const { data } = await axios.get<RecentMovement[] | { results: RecentMovement[] }>('stock/mouvements/?page_size=5', { signal })
      const rows = Array.isArray(data) ? data : data?.results
      if (!Array.isArray(rows)) throw new Error('Réponse des mouvements invalide.')
      return [...rows].sort((a, b) => (b.timestamp || b.date || '').localeCompare(a.timestamp || a.date || '') || b.id - a.id).slice(0, 5)
    },
  })
  const stats = statsQuery.isError ? null : statsQuery.data
  const products = productsQuery.isError ? undefined : productsQuery.data
  const salesData = revenuesQuery.isError ? [] : revenuesQuery.data ?? []
  const isLoading = statsQuery.isPending || productsQuery.isPending || revenuesQuery.isPending
  const isRefreshing = statsQuery.isFetching || productsQuery.isFetching || revenuesQuery.isFetching || movementsQuery.isFetching
  const connectionError = statsQuery.isError || productsQuery.isError || revenuesQuery.isError
  const criticalProductsState = useMemo(() => (products ?? [])
    .filter(p => p.current_stock === 0 || (p.stock_threshold > 0 && p.current_stock / p.stock_threshold <= 0.5))
    .sort((a, b) => (a.current_stock === 0 ? 0 : a.current_stock / a.stock_threshold) - (b.current_stock === 0 ? 0 : b.current_stock / b.stock_threshold))
    .map(p => ({ ...p, stock: p.current_stock, critical: p.stock_threshold,
      status: calculateStatus(p.current_stock, p.stock_threshold), days: 0 })), [products])
  const stockData: StockData[] = useMemo(() => (products ?? [])
    .filter(p => p.current_stock <= p.stock_threshold)
    .sort((a, b) => (a.stock_threshold > 0 ? a.current_stock / a.stock_threshold : 0) - (b.stock_threshold > 0 ? b.current_stock / b.stock_threshold : 0))
    .slice(0, 20)
    .map(p => ({ product: p.name, current: p.current_stock, critical: p.stock_threshold })), [products])
  const categoryStockData: CategoryStockData[] = useMemo(() => {
    const totals: Record<string, number> = {}
    for (const product of products ?? []) {
      const category = product.category_name || product.category?.toString() || 'Non catégorisé'
      totals[category] = (totals[category] ?? 0) + product.current_stock
    }
    return Object.entries(totals).map(([category, stock]) => ({ category, stock })).sort((a, b) => b.stock - a.stock)
  }, [products])
  const [requestedPage, setCurrentPage] = useState(1)
  const totalPages = Math.ceil(criticalProductsState.length / ITEMS_PER_PAGE)
  const currentPage = Math.min(requestedPage, Math.max(totalPages, 1))
  const pagedCriticalProducts = criticalProductsState.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE)
  const goToPage = useCallback((page: number) => setCurrentPage(Math.max(1, Math.min(page, totalPages))), [totalPages])
  const fetchCriticalProducts = () => productsQuery.refetch()
  const fetchStockData = () => productsQuery.refetch()
  const fetchCategoryStockData = () => productsQuery.refetch()
  const refreshAllData = async () => {
    const results = await Promise.all([statsQuery.refetch(), productsQuery.refetch(), revenuesQuery.refetch(), movementsQuery.refetch()])
    const failed = results.some(result => result.isError)
    toast({ title: failed ? 'Actualisation incomplète' : 'Données actualisées',
      description: failed ? 'Certaines données sont indisponibles. Réessayez.' : 'Les données disponibles sont à jour.',
      variant: failed ? 'destructive' : 'default' })
  }

  if (isLoading) return <DashboardSkeleton />

  const getVisiblePages = () => {
    if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i + 1)
    const half = 2
    let start = Math.max(1, currentPage - half)
    let end = Math.min(totalPages, currentPage + half)
    if (currentPage <= half + 1) end = Math.min(totalPages, 5)
    if (currentPage >= totalPages - half) start = Math.max(1, totalPages - 4)
    return Array.from({ length: end - start + 1 }, (_, i) => start + i)
  }

  return (
    <div className="ops-page">
      <OperationsHeading section="Opérations / Vue d’ensemble" title="Tableau de bord"
        description="Repérez les ruptures et suivez les derniers mouvements de stock."
        actions={<>
          <Button variant="outline" onClick={refreshAllData} disabled={isRefreshing}><RefreshCw className={isRefreshing ? 'animate-spin' : ''} />{isRefreshing ? 'Actualisation…' : 'Actualiser'}</Button>
          <Button asChild><Link to="/stock"><Package /> Consulter le stock</Link></Button>
        </>} />

      {connectionError && (
        <Alert variant="destructive" className="animate-in fade-in slide-in-from-top-4 duration-500">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Erreur de connexion</AlertTitle>
          <AlertDescription>
            Certaines données sont indisponibles. Vérifiez votre connexion, puis utilisez Actualiser pour réessayer.
          </AlertDescription>
        </Alert>
      )}

      <div className="ops-grid" aria-label="Indicateurs de stock">
        <OperationsMetric label="Produits actifs" value={stats?.total_produits?.toLocaleString('fr-FR') ?? '—'} icon={<Package />} />
        <OperationsMetric label="Valeur du stock" value={stats?.total_stock_value != null ? `${Number(stats.total_stock_value).toLocaleString('fr-FR')} Ar` : '—'} icon={<Wallet />} />
        <OperationsMetric label="En rupture" value={stats?.total_stock_rupture ?? '—'} icon={<AlertTriangle />} note="Produits sans stock" />
      </div>
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
      {/* ── Tableau produits critiques avec pagination ─────────────────────── */}
      <section className="ops-surface ops-attention" aria-labelledby="ops-attention-title">
        <div className="ops-section-head">
          <div>
            <h2 id="ops-attention-title" className="ops-section-title">À traiter</h2>
            <CardDescription>
              Produits en rupture, critiques ou faibles —{" "}
              {productsQuery.isError ? 'données indisponibles' : `${Math.min(currentPage * ITEMS_PER_PAGE, criticalProductsState.length)} / ${criticalProductsState.length} affichés`}
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild><Link to="/product-manager">Réapprovisionner</Link></Button>
            <Button variant="outline" size="sm" asChild><Link to="/stock?vue=alertes">Voir les alertes <ArrowRight /></Link></Button>
          </div>
        </div>

        <div className="pb-3">
          <div className="min-w-0">
            {isLoading ? (
              <div className="text-center py-4">
                <div className="inline-block w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin"></div>
                <span className="ml-2">Chargement des produits critiques...</span>
              </div>
            ) : productsQuery.isError ? (
              <div role="alert" className="py-8 text-center">
                <p>Impossible de vérifier les produits critiques.</p>
                <Button variant="outline" className="mt-3" onClick={fetchCriticalProducts} disabled={isRefreshing}>Réessayer</Button>
              </div>
            ) : criticalProductsState.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <Package className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>Aucun produit critique trouvé</p>
                <p className="text-sm mt-1">Aucun produit en rupture, critique ou en stock faible dans le catalogue chargé.</p>
              </div>
            ) : (
              <>
                {pagedCriticalProducts.map(product => (
                  <div className="ops-row" key={product.id}>
                    <div className="min-w-0">
                      <strong className="text-sm">{product.name}</strong>
                      <p className="text-xs tabular-nums text-muted-foreground">Stock : {product.current_stock} · Seuil : {product.stock_threshold}</p>
                    </div>
                    <span className="ops-pill" data-tone={product.status === 'critical' ? 'danger' : 'warning'}>{product.current_stock === 0 ? 'Rupture' : product.status === 'critical' ? 'Critique' : 'Stock faible'}</span>
                    <Button variant="outline" size="sm" className="min-h-10" asChild><Link to={`/product/${product.id}`} aria-label={`Voir le produit ${product.name}`}>Voir le produit</Link></Button>
                  </div>
                ))}
                {totalPages > 1 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 pt-3">
                    <p className="text-sm text-muted-foreground">
                      Page <span className="font-medium text-foreground">{currentPage}</span> sur{" "}
                      <span className="font-medium text-foreground">{totalPages}</span>
                      {" "}· {criticalProductsState.length} produits
                    </p>
                    <div className="flex flex-wrap items-center gap-1">
                      <Button variant="outline" size="sm" onClick={() => goToPage(currentPage - 1)}
                        disabled={currentPage === 1} className="h-8 w-8 p-0" aria-label="Page précédente">
                        <ChevronLeft className="h-4 w-4" />
                      </Button>

                      {getVisiblePages()[0] > 1 && (
                        <>
                          <Button variant="outline" size="sm" onClick={() => goToPage(1)} className="h-8 w-8 p-0 text-xs">1</Button>
                          {getVisiblePages()[0] > 2 && <span className="px-1 text-muted-foreground text-sm">…</span>}
                        </>
                      )}

                      {getVisiblePages().map(page => (
                        <Button key={page} variant={page === currentPage ? "default" : "outline"} size="sm"
                          onClick={() => goToPage(page)} className="h-8 w-8 p-0 text-xs"
                          aria-current={page === currentPage ? "page" : undefined}>
                          {page}
                        </Button>
                      ))}

                      {getVisiblePages()[getVisiblePages().length - 1] < totalPages && (
                        <>
                          {getVisiblePages()[getVisiblePages().length - 1] < totalPages - 1 && (
                            <span className="px-1 text-muted-foreground text-sm">…</span>
                          )}
                          <Button variant="outline" size="sm" onClick={() => goToPage(totalPages)} className="h-8 w-8 p-0 text-xs">{totalPages}</Button>
                        </>
                      )}

                      <Button variant="outline" size="sm" onClick={() => goToPage(currentPage + 1)}
                        disabled={currentPage === totalPages} className="h-8 w-8 p-0" aria-label="Page suivante">
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </section>
        <div className="grid min-w-0 gap-4">
          <RecentMovements rows={movementsQuery.isError ? [] : movementsQuery.data ?? []} loading={movementsQuery.isPending} failed={movementsQuery.isError} />
          <section className="ops-surface ops-section-head" aria-labelledby="ops-jobs-title">
            <div><h2 className="ops-section-title" id="ops-jobs-title">Traitements</h2><p className="text-sm text-muted-foreground">Suivre les imports, lectures de documents et prévisions.</p></div>
            <Button variant="outline" onClick={() => window.dispatchEvent(new Event('predistock:jobs'))}><ListChecks /> Ouvrir le suivi</Button>
          </section>
        </div>
      </div>
      {/* Graphiques */}
      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="ops-surface">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <span className="w-2 h-6 bg-primary rounded-full"></span>
              Ventes mensuelles
            </CardTitle>
            <CardDescription>Revenus réels enregistrés</CardDescription>
          </CardHeader>
          <CardContent>
            {revenuesQuery.isError ? <p role="alert">Données de revenus indisponibles. Utilisez Actualiser pour réessayer.</p> : salesData.length === 0 ? <p>Aucune donnée de revenus enregistrée.</p> : <LineChart
              data={salesData}
              xAxisKey="month"
              lines={[
                { key: "actual", name: "Ventes Réelles", color: "#24665b" }
              ]}
              height={320}
            />}
          </CardContent>
        </Card>

        <Card className="ops-surface">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <span className="w-2 h-6 bg-primary rounded-full"></span>
                  Niveaux de Stock Actuels
                </CardTitle>
                <CardDescription>Les 20 produits les plus proches de la rupture</CardDescription>
              </div>
              <Button variant="outline" size="sm" onClick={fetchStockData} disabled={isRefreshing} className="gap-2 transition-all duration-300">
                <Package className="h-4 w-4" />
                Actualiser
              </Button>
            </div>
          </CardHeader>
          <CardContent className="relative">
            {stockData.length === 0 ? (
              <div className="flex items-center justify-center h-[320px] text-muted-foreground">
                {productsQuery.isError ? "Données de stock indisponibles. Réessayez avec Actualiser." : "Aucun produit sous le seuil."}
              </div>
            ) : (
              <div className="overflow-x-auto pb-4">
                <div style={{ minWidth: Math.max(600, stockData.length * 100) + 'px' }}>
                  <BarChart
                    data={stockData as unknown as Record<string, unknown>[]}
                    xAxisKey="product"
                    bars={[
                      { key: "current", name: "Stock Actuel", color: "#24665b", tooltip: (value) => `Stock actuel : ${value} unités` },
                      { key: "critical", name: "Seuil Critique", color: "hsl(var(--destructive))", tooltip: (value) => `Seuil critique : ${value} unités` }
                    ]}
                    height={320} showLegend showGrid showTooltip className="mt-4"
                    xAxisProps={{ angle: -45, textAnchor: "end", dominantBaseline: "auto", fontSize: 12, interval: 0, dy: 8, dx: -8 }}
                  />
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="xl:col-span-2 ops-surface">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <span className="w-2 h-6 bg-emerald-500 rounded-full"></span>
                  Stock Global par Catégorie
                </CardTitle>
                <CardDescription>Répartition réelle des stocks actuels par catégorie de produits</CardDescription>
              </div>
              <Button variant="outline" size="sm" onClick={fetchCategoryStockData} disabled={isRefreshing} className="gap-2 transition-all duration-300">
                <Package className="h-4 w-4" />
                Actualiser
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {categoryStockData.length === 0 ? (
              <div className="flex items-center justify-center h-[300px] text-muted-foreground">
                {productsQuery.isError ? "Données de catégories indisponibles. Réessayez avec Actualiser." : "Aucune donnée de catégorie enregistrée."}
              </div>
            ) : (
              <div className="overflow-x-auto pb-4">
                <div style={{ minWidth: Math.max(600, categoryStockData.length * 120) + 'px' }}>
                  <BarChart
                    data={categoryStockData as unknown as Record<string, unknown>[]}
                    xAxisKey="category"
                    bars={[{ key: "stock", name: "Stock Total (unités)", color: "rgb(16, 185, 129)", tooltip: (value) => `Stock : ${value} unités` }]}
                    height={300} showLegend showGrid showTooltip className="mt-4"
                    xAxisProps={{ angle: -30, textAnchor: "end", dominantBaseline: "auto", fontSize: 12, interval: 0, dy: 8, dx: -4 }}
                  />
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

    </div>
  )
}
