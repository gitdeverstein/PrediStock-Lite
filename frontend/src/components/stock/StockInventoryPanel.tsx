import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageControls } from "@/components/operations/OperationsUI"
import type { Product } from "@/hooks/useProducts"
import type { Category } from "@/types/types"
import { inventoryStatus } from "@/lib/inventory-status"
import { formatNumber } from "@/components/achat-vente/format"

type InventoryState = ReturnType<typeof inventoryStatus>

/** Valeurs renvoyées par inventoryStatus → clé de libellé et ton de pastille. */
const STATES: Record<InventoryState, { key: string; tone: "danger" | "warning" | "neutral" }> = {
  'Rupture': { key: "stock.status.rupture", tone: "danger" },
  'Critique': { key: "stock.status.critical", tone: "danger" },
  'Stock faible': { key: "stock.status.warning", tone: "warning" },
  'En stock': { key: "stock.status.inStock", tone: "neutral" },
}
const STATE_ORDER: InventoryState[] = ['Rupture', 'Critique', 'Stock faible', 'En stock']
const format = { format: (n: number) => formatNumber(n, { maximumFractionDigits: 3 }) }
const pageSize = 20

export function StockInventoryPanel({ products, categories, loading, failed, onRetry }: {
  products: Product[]; categories: Category[]; loading: boolean; failed: boolean; onRetry: () => void
}) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [category, setCategory] = useState('')
  const [requestedPage, setPage] = useState(1)
  const categoryNames = useMemo(() => new Map(categories.map(item => [String(item.id), item.name])), [categories])
  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('fr')
    return products.map((product): { product: Product; state: InventoryState } => ({ product, state: inventoryStatus(product.current_stock, product.stock_threshold) }))
      .filter(({ product, state }) => (!status || status === state) && (!category || String(product.category) === category)
        && (!term || [product.name, product.sku].some(value => value?.toLocaleLowerCase('fr').includes(term))))
  }, [products, search, status, category])
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const page = Math.min(requestedPage, pages)
  return <section className="ops-surface" aria-labelledby="stock-inventory-title">
    <div className="ops-section-head"><div>
      <h2 className="ops-section-title" id="stock-inventory-title">{t("stock.inventory.title")}</h2>
      <p className="text-sm text-muted-foreground">{t("stock.inventory.description")}</p>
    </div></div>
    <div className="ops-stock-filters">
      <label>{t("stock.inventory.search")}<Input type="search" placeholder={t("stock.inventory.searchPlaceholder")} value={search} onChange={event => { setSearch(event.target.value); setPage(1) }} /></label>
      <label>{t("stock.inventory.status")}<select value={status} onChange={event => { setStatus(event.target.value); setPage(1) }}>
        <option value="">{t("stock.inventory.allStatuses")}</option>
        {STATE_ORDER.map(value => <option key={value} value={value}>{t(STATES[value].key)}</option>)}
      </select></label>
      <label>{t("stock.inventory.category")}<select value={category} onChange={event => { setCategory(event.target.value); setPage(1) }}>
        <option value="">{t("stock.inventory.allCategories")}</option>
        {categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      {(search || status || category) && <Button variant="outlined" className="self-end" onClick={() => { setSearch(''); setStatus(''); setCategory(''); setPage(1) }}>{t("stock.inventory.clearFilters")}</Button>}
    </div>
    {failed ? <div className="space-y-3 px-4 pb-4"><p role="alert">{t("stock.inventory.error")}</p><Button variant="outlined" onClick={onRetry}>{t("stock.retry")}</Button></div>
      : loading ? <p role="status" className="px-4 pb-4">{t("stock.inventory.loading")}</p>
      : <>
        <p role="status" className="px-4 pb-3 text-xs text-muted-foreground">{t("stock.inventory.count", { count: filtered.length })}</p>
        {filtered.length === 0 ? <p className="border-t p-4 text-sm text-muted-foreground">{t("stock.inventory.empty")}</p> :
          <Table className="ops-stock-table" aria-labelledby="stock-inventory-title">
            <TableHeader><TableRow>
              <TableHead scope="col">{t("stock.inventory.columns.product")}</TableHead>
              <TableHead scope="col" className="hidden md:table-cell">{t("stock.inventory.columns.category")}</TableHead>
              <TableHead scope="col" className="text-right">{t("stock.inventory.columns.quantity")}</TableHead>
              <TableHead scope="col" className="hidden text-right md:table-cell">{t("stock.inventory.columns.threshold")}</TableHead>
              <TableHead scope="col">{t("stock.inventory.columns.status")}</TableHead>
            </TableRow></TableHeader>
            <TableBody>{filtered.slice((page - 1) * pageSize, page * pageSize).map(({ product, state }) => <TableRow key={product.id}>
              <TableCell><Link className="ops-product-link" to={`/product/${product.id}`}>{product.name}</Link>{product.sku && <p className="text-xs text-muted-foreground">{product.sku}</p>}</TableCell>
              <TableCell className="hidden md:table-cell">{product.category != null ? categoryNames.get(String(product.category)) ?? '—' : '—'}</TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{format.format(product.current_stock)}</TableCell>
              <TableCell className="hidden text-right tabular-nums md:table-cell">{format.format(product.stock_threshold)}</TableCell>
              <TableCell><span className="ops-pill" data-tone={STATES[state].tone}>{t(STATES[state].key)}</span></TableCell>
            </TableRow>)}</TableBody>
          </Table>}
        {pages > 1 && <div className="px-4 pb-4">
          <PageControls page={page} totalPages={pages} onPageChange={setPage} label={t("stock.inventory.pagination")} />
        </div>}
      </>}
  </section>
}
