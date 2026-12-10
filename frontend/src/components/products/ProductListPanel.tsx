import { Package, Edit, Eye, Trash2, Filter, ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { Trans, useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { SearchBar } from "@/components/ui/search-bar"
import { TabsContent } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Label } from "@/components/ui/label"
import { StockStatusFilter } from "@/hooks/useProducts";
import { formatNumber } from "@/components/achat-vente/format";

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
interface Props {
  activeFilterCount: number;
  categories: { [key: number]: string; };
  currentPage: number;
  filterCategory: string;
  filterStatus: "all" | "en_stock" | "stock_faible" | "critique" | "rupture";
  filterUnit: string;
  getStatusBadge: (current_stock: number, threshold: number) => import("react/jsx-runtime").JSX.Element;
  getVisiblePages: () => number[];
  handleDeleteClick: (product: Product) => void;
  handleEditProduct: (product: Product) => void;
  handleExportCSV: () => Promise<void>;
  handleResetFilters: () => void;
  handleViewDetails: (id: string) => void | Promise<void>;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  products: import("@/hooks/useProducts").Product[];
  searchTerm: string;
  setCurrentPage: React.Dispatch<React.SetStateAction<number>>;
  setFilterCategory: React.Dispatch<React.SetStateAction<string>>;
  setFilterStatus: React.Dispatch<React.SetStateAction<import("@/hooks/useProducts").StockStatusFilter>>;
  setFilterUnit: React.Dispatch<React.SetStateAction<string>>;
  setSearchTerm: React.Dispatch<React.SetStateAction<string>>;
  setShowImportModal: React.Dispatch<React.SetStateAction<boolean>>;
  statusLabel: Record<import("@/hooks/useProducts").StockStatusFilter, string>;
  totalCount: number;
  totalPages: number;
}

/** Status options of the filter, each with the dot colour of its pill. */
const STATUS_OPTIONS = [
  { value: "en_stock", dot: "bg-(--md-success)" },
  { value: "stock_faible", dot: "bg-(--md-warning)" },
  { value: "critique", dot: "bg-(--md-error)" },
  { value: "rupture", dot: "bg-(--md-error)" },
] as const

export function ProductListPanel({ activeFilterCount, categories, currentPage, filterCategory, filterStatus, filterUnit, getStatusBadge, getVisiblePages, handleDeleteClick, handleEditProduct, handleExportCSV, handleResetFilters, handleViewDetails, hasNextPage, hasPreviousPage, products, searchTerm, setCurrentPage, setFilterCategory, setFilterStatus, setFilterUnit, setSearchTerm, setShowImportModal, statusLabel, totalCount, totalPages }: Props) {
  const { t } = useTranslation()
  const visiblePages = getVisiblePages()
  const firstVisible = visiblePages[0]
  const lastVisible = visiblePages[visiblePages.length - 1]
  return (<TabsContent value="inventory">
          <Card>
            <CardHeader>
              <CardTitle>{t("products.list.title")}</CardTitle>
              <CardDescription>{t("products.list.description")}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="mb-6 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
                <SearchBar
                  className="min-w-0 flex-1"
                  label={t("products.list.searchLabel")}
                  placeholder={t("products.list.searchPlaceholder")}
                  value={searchTerm}
                  onValueChange={(value) => { setSearchTerm(value); setCurrentPage(1) }}
                />

                <div className="flex flex-wrap gap-2">
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outlined" aria-label={activeFilterCount > 0 ? `${t("products.list.filter")} (${t("products.list.activeFilters", { count: activeFilterCount })})` : undefined}>
                        <Filter className="h-4 w-4" />
                        {t("products.list.filter")}
                        {activeFilterCount > 0 && (
                          <span aria-hidden="true" className="ml-1 inline-grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-xs font-semibold text-primary-foreground">{activeFilterCount}</span>
                        )}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-[min(20rem,calc(100vw-1rem))]">
                      <div className="grid gap-4">
                        <div className="space-y-1">
                          <h2 className="font-medium leading-none">{t("products.list.filtersTitle")}</h2>
                          <p className="text-sm text-muted-foreground">{t("products.list.filtersText")}</p>
                        </div>
                        <div className="grid gap-3">
                          <div className="grid gap-1">
                            <Label htmlFor="category">{t("products.list.category")}</Label>
                            <Select value={filterCategory} onValueChange={(val) => { setFilterCategory(val); setCurrentPage(1) }}>
                              <SelectTrigger id="category"><SelectValue placeholder={t("products.list.allCategories")} /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="all">{t("products.list.allCategories")}</SelectItem>
                                {Object.entries(categories).map(([id, name]) => (
                                  <SelectItem key={id} value={id}>{name}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="grid gap-1">
                            <Label htmlFor="unit">{t("products.list.unit")}</Label>
                            <Input id="unit" placeholder={t("products.list.unitPlaceholder")} value={filterUnit}
                              onChange={(e) => { setFilterUnit(e.target.value); setCurrentPage(1) }} />
                          </div>
                          <div className="grid gap-1">
                            <Label htmlFor="status">{t("products.list.stockStatus")}</Label>
                            <Select value={filterStatus} onValueChange={(val) => { setFilterStatus(val as StockStatusFilter); setCurrentPage(1) }}>
                              <SelectTrigger id="status"><SelectValue placeholder={t("products.list.allStatuses")} /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="all">{t("products.list.allStatuses")}</SelectItem>
                                {STATUS_OPTIONS.map(option => (
                                  <SelectItem key={option.value} value={option.value}>
                                    <span className="flex items-center gap-2"><span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full ${option.dot}`} />{statusLabel[option.value]}</span>
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        <Button variant="text" className="w-full" onClick={handleResetFilters}>
                          <RotateCcw className="h-4 w-4" />{t("products.list.resetFilters")}
                        </Button>
                      </div>
                    </PopoverContent>
                  </Popover>

                  <Button variant="outlined" onClick={() => setShowImportModal(true)}>{t("products.list.import")}</Button>
                  <Button variant="outlined" onClick={handleExportCSV}>{t("products.list.export")}</Button>
                </div>
              </div>

              <div className="ops-ledger-scroller rounded-md border" role="region" tabIndex={0} aria-label={t("products.list.tableLabel")}>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("products.list.columns.product")}</TableHead>
                      <TableHead>{t("products.list.columns.category")}</TableHead>
                      <TableHead className="text-right">{t("products.list.columns.price")}</TableHead>
                      <TableHead className="text-right">{t("products.list.columns.quantity")}</TableHead>
                      <TableHead>{t("products.list.columns.unit")}</TableHead>
                      <TableHead>{t("products.list.columns.status")}</TableHead>
                      <TableHead><span className="sr-only">{t("products.list.columns.actions")}</span></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {products.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                          {filterStatus !== "all" ? t("products.list.emptyWithStatus", { status: statusLabel[filterStatus] }) : t("products.list.empty")}
                        </TableCell>
                      </TableRow>
                    ) : products.map((product) => (
                      <TableRow key={product.id} onClick={() => handleViewDetails(String(product.id))} className="cursor-pointer transition-colors hover:bg-muted/50">
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted">
                              {product.product_img
                                ? <img src={product.product_img} alt="" className="h-8 w-8 rounded-lg object-cover" />
                                : <Package aria-hidden="true" className="h-4 w-4 text-muted-foreground" />}
                            </div>
                            <p className="font-medium">{product.name}</p>
                          </div>
                        </TableCell>
                        <TableCell>{product.category ? (categories[product.category] || t("products.list.unknownCategory")) : t("products.list.uncategorized")}</TableCell>
                        <TableCell className="text-right tabular-nums">{t("products.list.price", { price: formatNumber(parseFloat(product.price)) })}</TableCell>
                        <TableCell className="text-right tabular-nums">{product.current_stock}</TableCell>
                        <TableCell>{product.unite_mesure || "—"}</TableCell>
                        <TableCell>{getStatusBadge(product.current_stock, product.stock_threshold)}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1">
                            <Button type="button" variant="text" size="icon" aria-label={t("products.list.view", { name: product.name })} onClick={(e) => { e.stopPropagation(); handleViewDetails(String(product.id)) }}><Eye /></Button>
                            <Button type="button" variant="text" size="icon" aria-label={t("products.list.edit", { name: product.name })} onClick={(e) => { e.stopPropagation(); handleEditProduct(product) }}><Edit /></Button>
                            <Button type="button" variant="text" size="icon" className="text-destructive" aria-label={t("products.list.delete", { name: product.name })} onClick={(e) => { e.stopPropagation(); handleDeleteClick(product) }}><Trash2 /></Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <nav aria-label={t("products.list.pagination")} className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">
                  <Trans i18nKey="products.list.summary" count={totalCount} values={{ page: currentPage, total: totalPages, count: totalCount }}
                    components={{ strong: <span className="font-medium text-foreground" /> }} />
                  {filterStatus !== "all" && <> · <Trans i18nKey="products.list.filteredBy" values={{ status: statusLabel[filterStatus] }} components={{ strong: <strong className="text-foreground" /> }} /></>}
                </p>
                <div className="flex items-center gap-1">
                  <Button variant="outlined" size="sm" onClick={() => setCurrentPage(currentPage - 1)} disabled={!hasPreviousPage} className="h-9 w-9 p-0" aria-label={t("products.list.previous")}>
                    <ChevronLeft className="h-4 w-4" />
                  </Button>

                  {firstVisible > 1 && (
                    <>
                      <Button variant="outlined" size="sm" onClick={() => setCurrentPage(1)} className="h-9 w-9 p-0 text-xs" aria-label={t("products.list.goTo", { page: 1 })}>1</Button>
                      {firstVisible > 2 && <span aria-hidden="true" className="px-1 text-sm text-muted-foreground">…</span>}
                    </>
                  )}

                  {visiblePages.map(page => (
                    <Button key={page} variant={page === currentPage ? "filled" : "outlined"} size="sm"
                      onClick={() => setCurrentPage(page)} className="h-9 w-9 p-0 text-xs"
                      aria-label={t("products.list.goTo", { page })}
                      aria-current={page === currentPage ? "page" : undefined}>
                      {page}
                    </Button>
                  ))}

                  {lastVisible < totalPages && (
                    <>
                      {lastVisible < totalPages - 1 && <span aria-hidden="true" className="px-1 text-sm text-muted-foreground">…</span>}
                      <Button variant="outlined" size="sm" onClick={() => setCurrentPage(totalPages)} className="h-9 w-9 p-0 text-xs" aria-label={t("products.list.goTo", { page: totalPages })}>{totalPages}</Button>
                    </>
                  )}

                  <Button variant="outlined" size="sm" onClick={() => setCurrentPage(currentPage + 1)} disabled={!hasNextPage} className="h-9 w-9 p-0" aria-label={t("products.list.next")}>
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </nav>
            </CardContent>
          </Card>
        </TabsContent>);
}
