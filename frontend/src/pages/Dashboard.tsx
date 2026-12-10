import { RecentMovements, type RecentMovement } from "@/components/operations/RecentMovements"
import { Package, AlertTriangle, Wallet, RefreshCw, ChevronLeft, ChevronRight, ArrowRight, ListChecks } from "lucide-react"
import { OperationsHeading, OperationsMetric } from "@/components/operations/OperationsUI"
import { LineChart } from "@/components/charts/LineChart"
import { BarChart } from "@/components/charts/BarChart"
import { useState, useCallback, useMemo } from "react"
import { Trans, useTranslation } from "react-i18next"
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
import { formatAmount, formatNumber } from "@/components/achat-vente/format"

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
  const { t } = useTranslation()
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
      const category = product.category_name || product.category?.toString() || t("dashboard.categories.uncategorized")
      totals[category] = (totals[category] ?? 0) + product.current_stock
    }
    return Object.entries(totals).map(([category, stock]) => ({ category, stock })).sort((a, b) => b.stock - a.stock)
  }, [products, t])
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
    toast({ title: t(failed ? "dashboard.refreshResult.partialTitle" : "dashboard.refreshResult.doneTitle"),
      description: t(failed ? "dashboard.refreshResult.partialText" : "dashboard.refreshResult.doneText"),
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
      <OperationsHeading title={t("dashboard.title")}
        description={t("dashboard.description")}
        actions={<>
          <Button variant="outlined" onClick={refreshAllData} disabled={isRefreshing}><RefreshCw className={isRefreshing ? 'animate-spin motion-reduce:animate-none' : ''} />{isRefreshing ? t("dashboard.refreshing") : t("dashboard.refresh")}</Button>
          <Button asChild><Link to="/stock"><Package /> {t("dashboard.viewStock")}</Link></Button>
        </>} />

      {connectionError && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{t("dashboard.connectionError.title")}</AlertTitle>
          <AlertDescription>{t("dashboard.connectionError.text")}</AlertDescription>
        </Alert>
      )}

      <div className="ops-grid" role="group" aria-label={t("dashboard.metrics.label")}>
        <OperationsMetric label={t("dashboard.metrics.activeProducts")} value={stats?.total_produits != null ? formatNumber(stats.total_produits) : '—'} icon={<Package />} />
        <OperationsMetric label={t("dashboard.metrics.stockValue")} value={stats?.total_stock_value != null ? formatAmount(stats.total_stock_value) : '—'} icon={<Wallet />} />
        <OperationsMetric label={t("dashboard.metrics.outOfStock")} value={stats?.total_stock_rupture ?? '—'} icon={<AlertTriangle />} note={t("dashboard.metrics.outOfStockNote")} />
      </div>
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
      {/* Products that need restocking, paginated */}
      <section className="ops-surface" aria-labelledby="ops-attention-title">
        <div className="ops-section-head">
          <div className="flex min-w-0 items-start gap-3">
            <span aria-hidden="true" className="ops-metric-icon" data-tone="warning"><AlertTriangle /></span>
            <div className="min-w-0">
              <h2 id="ops-attention-title" className="ops-section-title">{t("dashboard.attention.title")}</h2>
              <p className="text-sm text-muted-foreground">
                {productsQuery.isError
                  ? t("dashboard.attention.summaryUnavailable")
                  : t("dashboard.attention.summary", { shown: Math.min(currentPage * ITEMS_PER_PAGE, criticalProductsState.length), total: criticalProductsState.length })}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outlined" size="sm" asChild><Link to="/product-manager">{t("dashboard.attention.restock")}</Link></Button>
            <Button variant="outlined" size="sm" asChild><Link to="/stock?vue=alertes">{t("dashboard.attention.viewAlerts")} <ArrowRight /></Link></Button>
          </div>
        </div>

        <div className="min-w-0 pb-3">
          {productsQuery.isError ? (
            <div role="alert" className="py-8 text-center">
              <p>{t("dashboard.attention.error")}</p>
              <Button variant="outlined" className="mt-3" onClick={fetchCriticalProducts} disabled={isRefreshing}>{t("dashboard.attention.retry")}</Button>
            </div>
          ) : criticalProductsState.length === 0 ? (
            <div className="px-4 py-8 text-center text-muted-foreground">
              <Package aria-hidden="true" className="mx-auto mb-4 h-12 w-12 opacity-50" />
              <p className="font-medium text-foreground">{t("dashboard.attention.emptyTitle")}</p>
              <p className="mt-1 text-sm">{t("dashboard.attention.emptyText")}</p>
            </div>
          ) : (
            <>
              {pagedCriticalProducts.map(product => (
                <div className="ops-row" key={product.id}>
                  <div className="min-w-0">
                    <strong className="text-sm">{product.name}</strong>
                    <p className="text-xs tabular-nums text-muted-foreground">{t("dashboard.attention.stockLine", { stock: product.current_stock, threshold: product.stock_threshold })}</p>
                  </div>
                  <span className="ops-pill" data-tone={product.status === 'critical' ? 'danger' : 'warning'}>{t(product.current_stock === 0 ? "dashboard.attention.status.outOfStock" : product.status === 'critical' ? "dashboard.attention.status.critical" : "dashboard.attention.status.low")}</span>
                  <Button variant="outlined" size="sm" className="min-h-10" asChild><Link to={`/product/${product.id}`} aria-label={t("dashboard.attention.viewProductNamed", { name: product.name })}>{t("dashboard.attention.viewProduct")}</Link></Button>
                </div>
              ))}
              {totalPages > 1 && (
                <nav aria-label={t("dashboard.attention.title")} className="flex flex-wrap items-center justify-between gap-2 border-t px-4 pt-3">
                  <p className="text-sm text-muted-foreground">
                    <Trans i18nKey="dashboard.pagination.summary" values={{ page: currentPage, total: totalPages, count: criticalProductsState.length }}
                      components={{ strong: <span className="font-medium text-foreground" /> }} />
                  </p>
                  <div className="flex flex-wrap items-center gap-1">
                    <Button variant="outlined" size="sm" onClick={() => goToPage(currentPage - 1)}
                      disabled={currentPage === 1} className="h-9 w-9 p-0" aria-label={t("dashboard.pagination.previous")}>
                      <ChevronLeft className="h-4 w-4" />
                    </Button>

                    {getVisiblePages()[0] > 1 && (
                      <>
                        <Button variant="outlined" size="sm" onClick={() => goToPage(1)} className="h-9 w-9 p-0 text-xs" aria-label={t("dashboard.pagination.goTo", { page: 1 })}>1</Button>
                        {getVisiblePages()[0] > 2 && <span aria-hidden="true" className="px-1 text-sm text-muted-foreground">…</span>}
                      </>
                    )}

                    {getVisiblePages().map(page => (
                      <Button key={page} variant={page === currentPage ? "filled" : "outlined"} size="sm"
                        onClick={() => goToPage(page)} className="h-9 w-9 p-0 text-xs"
                        aria-label={t("dashboard.pagination.goTo", { page })}
                        aria-current={page === currentPage ? "page" : undefined}>
                        {page}
                      </Button>
                    ))}

                    {getVisiblePages()[getVisiblePages().length - 1] < totalPages && (
                      <>
                        {getVisiblePages()[getVisiblePages().length - 1] < totalPages - 1 && (
                          <span aria-hidden="true" className="px-1 text-sm text-muted-foreground">…</span>
                        )}
                        <Button variant="outlined" size="sm" onClick={() => goToPage(totalPages)} className="h-9 w-9 p-0 text-xs" aria-label={t("dashboard.pagination.goTo", { page: totalPages })}>{totalPages}</Button>
                      </>
                    )}

                    <Button variant="outlined" size="sm" onClick={() => goToPage(currentPage + 1)}
                      disabled={currentPage === totalPages} className="h-9 w-9 p-0" aria-label={t("dashboard.pagination.next")}>
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                </nav>
              )}
            </>
          )}
        </div>
      </section>
        <div className="grid min-w-0 gap-4">
          <RecentMovements rows={movementsQuery.isError ? [] : movementsQuery.data ?? []} loading={movementsQuery.isPending} failed={movementsQuery.isError} />
          <section className="ops-surface ops-section-head" aria-labelledby="ops-jobs-title">
            <div><h2 className="ops-section-title" id="ops-jobs-title">{t("dashboard.jobs.title")}</h2><p className="text-sm text-muted-foreground">{t("dashboard.jobs.text")}</p></div>
            <Button variant="outlined" onClick={() => window.dispatchEvent(new Event('predistock:jobs'))}><ListChecks /> {t("dashboard.jobs.open")}</Button>
          </section>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="ops-surface">
          <CardHeader>
            <CardTitle>{t("dashboard.sales.title")}</CardTitle>
            <CardDescription>{t("dashboard.sales.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            {revenuesQuery.isError ? <p role="alert">{t("dashboard.sales.error")}</p> : salesData.length === 0 ? <p className="text-muted-foreground">{t("dashboard.sales.empty")}</p> : <LineChart
              data={salesData}
              xAxisKey="month"
              lines={[
                { key: "actual", name: t("dashboard.sales.series"), color: "var(--md-primary)" }
              ]}
              height={320}
            />}
          </CardContent>
        </Card>

        <Card className="ops-surface">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>{t("dashboard.stockLevels.title")}</CardTitle>
                <CardDescription>{t("dashboard.stockLevels.description")}</CardDescription>
              </div>
              <Button variant="outlined" size="sm" onClick={fetchStockData} disabled={isRefreshing}>
                <RefreshCw className="h-4 w-4" />
                {t("dashboard.refresh")}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="relative">
            {stockData.length === 0 ? (
              <div className="flex h-[320px] items-center justify-center text-muted-foreground">
                {productsQuery.isError ? t("dashboard.stockLevels.error") : t("dashboard.stockLevels.empty")}
              </div>
            ) : (
              <div className="overflow-x-auto pb-4">
                <div style={{ minWidth: Math.max(600, stockData.length * 100) + 'px' }}>
                  <BarChart
                    data={stockData as unknown as Record<string, unknown>[]}
                    xAxisKey="product"
                    bars={[
                      { key: "current", name: t("dashboard.stockLevels.current"), color: "var(--md-primary)", tooltip: (value) => t("dashboard.stockLevels.currentTooltip", { value }) },
                      { key: "critical", name: t("dashboard.stockLevels.threshold"), color: "var(--destructive)", tooltip: (value) => t("dashboard.stockLevels.thresholdTooltip", { value }) }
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

      <Card className="ops-surface">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>{t("dashboard.categories.title")}</CardTitle>
              <CardDescription>{t("dashboard.categories.description")}</CardDescription>
            </div>
            <Button variant="outlined" size="sm" onClick={fetchCategoryStockData} disabled={isRefreshing}>
              <RefreshCw className="h-4 w-4" />
              {t("dashboard.refresh")}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {categoryStockData.length === 0 ? (
            <div className="flex h-[300px] items-center justify-center text-muted-foreground">
              {productsQuery.isError ? t("dashboard.categories.error") : t("dashboard.categories.empty")}
            </div>
          ) : (
            <div className="overflow-x-auto pb-4">
              <div style={{ minWidth: Math.max(600, categoryStockData.length * 120) + 'px' }}>
                <BarChart
                  data={categoryStockData as unknown as Record<string, unknown>[]}
                  xAxisKey="category"
                  bars={[{ key: "stock", name: t("dashboard.categories.series"), color: "var(--md-primary)", tooltip: (value) => t("dashboard.categories.tooltip", { value }) }]}
                  height={300} showLegend showGrid showTooltip className="mt-4"
                  xAxisProps={{ angle: -30, textAnchor: "end", dominantBaseline: "auto", fontSize: 12, interval: 0, dy: 8, dx: -4 }}
                />
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
