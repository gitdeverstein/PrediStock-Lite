import { useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { Product } from "@/hooks/useProducts"
import type { Category } from "@/types/types"
import { inventoryStatus } from "@/lib/inventory-status"

const statuses = ['Rupture', 'Critique', 'Stock faible', 'En stock']
const format = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 })
const pageSize = 20

export function StockInventoryPanel({ products, categories, loading, failed, onRetry }: {
  products: Product[]; categories: Category[]; loading: boolean; failed: boolean; onRetry: () => void
}) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [category, setCategory] = useState('')
  const [requestedPage, setPage] = useState(1)
  const categoryNames = useMemo(() => new Map(categories.map(item => [String(item.id), item.name])), [categories])
  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('fr')
    return products.map(product => ({ product, state: inventoryStatus(product.current_stock, product.stock_threshold) }))
      .filter(({ product, state }) => (!status || status === state) && (!category || String(product.category) === category)
        && (!term || [product.name, product.sku].some(value => value?.toLocaleLowerCase('fr').includes(term))))
  }, [products, search, status, category])
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const page = Math.min(requestedPage, pages)
  return <section className="ops-surface" aria-labelledby="stock-inventory-title">
    <div className="ops-section-head"><div>
      <h2 className="ops-section-title" id="stock-inventory-title">Stock par produit</h2>
      <p className="text-sm text-muted-foreground">Quantité et statut issus du catalogue.</p>
    </div></div>
    <div className="ops-stock-filters">
      <label>Rechercher<Input type="search" placeholder="Nom ou référence" value={search} onChange={event => { setSearch(event.target.value); setPage(1) }} /></label>
      <label>Statut<select value={status} onChange={event => { setStatus(event.target.value); setPage(1) }}><option value="">Tous les statuts</option>{statuses.map(value => <option key={value}>{value}</option>)}</select></label>
      <label>Catégorie<select value={category} onChange={event => { setCategory(event.target.value); setPage(1) }}><option value="">Toutes les catégories</option>{categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      {(search || status || category) && <Button variant="outline" className="self-end" onClick={() => { setSearch(''); setStatus(''); setCategory(''); setPage(1) }}>Effacer les filtres</Button>}
    </div>
    {failed ? <div className="space-y-3 px-4 pb-4"><p role="alert">Impossible de charger le catalogue.</p><Button variant="outline" onClick={onRetry}>Réessayer</Button></div>
      : loading ? <p role="status" className="px-4 pb-4">Chargement du catalogue…</p>
      : <>
        <p role="status" className="px-4 pb-3 text-xs text-muted-foreground">{filtered.length} produit(s){pages > 1 ? ` · Page ${page} sur ${pages}` : ''}</p>
        {filtered.length === 0 ? <p className="border-t p-4 text-sm text-muted-foreground">Aucun produit ne correspond à ces critères.</p> :
          <Table className="ops-stock-table" aria-labelledby="stock-inventory-title">
            <TableHeader><TableRow>
              <TableHead scope="col">Produit</TableHead><TableHead scope="col" className="hidden md:table-cell">Catégorie</TableHead>
              <TableHead scope="col" className="text-right">Quantité</TableHead><TableHead scope="col" className="hidden text-right md:table-cell">Seuil</TableHead><TableHead scope="col">Statut</TableHead>
            </TableRow></TableHeader>
            <TableBody>{filtered.slice((page - 1) * pageSize, page * pageSize).map(({ product, state }) => <TableRow key={product.id}>
              <TableCell><Link className="ops-product-link" to={`/product/${product.id}`}>{product.name}</Link>{product.sku && <p className="text-xs text-muted-foreground">{product.sku}</p>}</TableCell>
              <TableCell className="hidden md:table-cell">{product.category != null ? categoryNames.get(String(product.category)) ?? '—' : '—'}</TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{format.format(product.current_stock)}</TableCell>
              <TableCell className="hidden text-right tabular-nums md:table-cell">{format.format(product.stock_threshold)}</TableCell>
              <TableCell><span className="ops-pill" data-tone={state === 'En stock' ? 'neutral' : state === 'Stock faible' ? 'warning' : 'danger'}>{state}</span></TableCell>
            </TableRow>)}</TableBody>
          </Table>}
        {pages > 1 && <div className="flex flex-wrap justify-end gap-2 border-t p-3">
          <Button variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>Page précédente</Button>
          <Button variant="outline" disabled={page === pages} onClick={() => setPage(page + 1)}>Page suivante</Button>
        </div>}
      </>}
  </section>
}