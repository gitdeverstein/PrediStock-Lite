import { useId, useState } from "react"
import { Trans, useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { NativeSelect } from "@/components/ui/native-select"
import { SearchBar } from "@/components/ui/search-bar"
import { CalendarDays, CircleCheck, CircleOff, Eye, Pencil, Truck } from "lucide-react"
import { OperationsMetric, PageControls } from "@/components/operations/OperationsUI"
import { SegmentFilter } from "@/components/achat-vente/LedgerUI"
import { formatDate } from "@/components/achat-vente/format"
import { Supplier } from "@/types/types"
import { SupplierLike } from "@/types/suppliers"

export const transformSupplier = (supplier: Supplier): SupplierLike => ({
  id: supplier.id,
  name: supplier.name,
  email: supplier.email,
  phone: supplier.phone ?? '',
  leadTime: supplier.lead_time ?? 0,
  minOrderQuantity: supplier.min_order_quantity ?? 0,
  maxOrderQuantity: supplier.max_order_quantity ?? 0,
  isActive: Boolean(supplier.is_active),
  createdAt: supplier.created_at
})

const isActive = (supplier: Supplier): boolean => supplier.is_active === true

const TH = "h-10 px-3 text-left align-middle text-xs font-medium text-muted-foreground"
const TD = "px-3 py-3 align-middle"

interface SupplierStatsProps {
  suppliers: Supplier[]
  searchTerm: string
  selectedSupplier: string
  onSearchChange: (value: string) => void
  onStatusChange: (value: string) => void
  onViewSupplier: (supplier: Supplier) => void
  onEditSupplier: (supplier: Supplier) => void
}

export function SupplierStats({
  suppliers,
  searchTerm,
  selectedSupplier,
  onSearchChange,
  onStatusChange,
  onViewSupplier,
  onEditSupplier,
}: SupplierStatsProps) {
  const { t } = useTranslation()
  const productFilterId = useId()
  const [currentPage, setCurrentPage] = useState(1)
  const [productFilter, setProductFilter] = useState("")
  const pageSize = 30

  const activeCount = suppliers.filter(isActive).length
  const avgLeadTime = suppliers.length > 0
    ? suppliers.reduce((sum, s) => sum + (s.lead_time ?? 0), 0) / suppliers.length
    : 0

  // ── Liste de tous les produits uniques pour le filtre ──────────────────────
  const allProducts = Array.from(
    new Map(
      suppliers
        .flatMap(s => s.products ?? [])
        .map(p => [p.id, p])
    ).values()
  ).sort((a, b) => a.name.localeCompare(b.name))

  const filteredSuppliers = suppliers
    .filter(supplier => {
      if (selectedSupplier === 'active') return isActive(supplier)
      if (selectedSupplier === 'inactive') return !isActive(supplier)
      return true
    })
    .filter(supplier =>
      supplier.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      supplier.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (supplier.phone ?? '').includes(searchTerm)
    )
    // ── Filtre par produit ─────────────────────────────────────────────────
    .filter(supplier => {
      if (!productFilter || productFilter === 'all') return true
      return (supplier.products ?? []).some(p => String(p.id) === productFilter)
    })

  const totalPages = Math.ceil(filteredSuppliers.length / pageSize)
  const paginatedSuppliers = filteredSuppliers.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  )

  const statusOptions = [
    { value: "all", label: t("suppliers.list.allStatuses") },
    { value: "active", label: t("suppliers.status.active") },
    { value: "inactive", label: t("suppliers.status.inactive") },
  ]

  return (
    <div className="space-y-6">
      <div className="ops-grid" role="group" aria-label={t("suppliers.metrics.label")}>
        <OperationsMetric label={t("suppliers.metrics.total")} value={suppliers.length} note={t("suppliers.metrics.totalNote")} icon={<Truck />} />
        <OperationsMetric label={t("suppliers.metrics.active")} value={activeCount} note={t("suppliers.metrics.activeNote")} icon={<CircleCheck />} />
        <OperationsMetric label={t("suppliers.metrics.leadTime")} value={t("suppliers.days", { count: Number(avgLeadTime.toFixed(1)) })}
          note={t("suppliers.metrics.leadTimeNote")} icon={<CalendarDays />} />
        <OperationsMetric label={t("suppliers.metrics.inactive")} value={suppliers.length - activeCount} note={t("suppliers.metrics.inactiveNote")} icon={<CircleOff />} />
      </div>

      <div className="flex flex-col items-stretch gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <SegmentFilter value={selectedSupplier} onChange={value => { onStatusChange(value); setCurrentPage(1) }}
            label={t("suppliers.list.statusFilter")} options={statusOptions} />
          <div className="sm:w-60">
            <label htmlFor={productFilterId} className="sr-only">{t("suppliers.list.productFilter")}</label>
            <NativeSelect id={productFilterId} value={productFilter || "all"} onChange={e => { setProductFilter(e.target.value); setCurrentPage(1) }}>
              <option value="all">{t("suppliers.list.allProducts")}</option>
              {allProducts.map(p => (
                <option key={p.id} value={String(p.id)}>
                  {p.name} {p.unite_mesure ? `(${p.unite_mesure})` : ''}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
        <SearchBar label={t("suppliers.list.search")} placeholder={t("suppliers.list.searchPlaceholder")} value={searchTerm}
          onValueChange={value => { onSearchChange(value); setCurrentPage(1) }} className="w-full lg:w-80" />
      </div>

      <div className="ops-surface">
        <div className="ops-ledger-scroller" tabIndex={0} role="region" aria-label={t("suppliers.list.table")}>
          <table className="w-full text-sm">
            <thead className="border-b bg-(--md-surface-container-low)">
              <tr>
                <th scope="col" className={TH}>{t("suppliers.list.columns.name")}</th>
                <th scope="col" className={TH}>{t("suppliers.list.columns.contact")}</th>
                <th scope="col" className={`${TH} text-right`}>{t("suppliers.list.columns.leadTime")}</th>
                <th scope="col" className={`${TH} whitespace-nowrap text-right`}>{t("suppliers.list.columns.orderRange")}</th>
                <th scope="col" className={TH}>{t("suppliers.list.columns.products")}</th>
                <th scope="col" className={TH}>{t("suppliers.list.columns.status")}</th>
                <th scope="col" className={TH}>{t("suppliers.list.columns.createdAt")}</th>
                <th scope="col" className={`${TH} text-right`}><span className="sr-only">{t("suppliers.list.columns.actions")}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {paginatedSuppliers.length === 0 ? (
                <tr><td colSpan={8} className="py-16 text-center text-muted-foreground">{t("suppliers.list.empty")}</td></tr>
              ) : paginatedSuppliers.map(supplier => (
                <tr key={supplier.id} className="hover:bg-(--md-surface-container-low)">
                  <td className={`${TD} font-medium`}>{supplier.name}</td>
                  <td className={TD}>
                    <div className="space-y-0.5">
                      <div>{supplier.email}</div>
                      <div className="whitespace-nowrap text-xs text-muted-foreground">{supplier.phone}</div>
                    </div>
                  </td>
                  <td className={`${TD} whitespace-nowrap text-right tabular-nums`}>{t("suppliers.days", { count: supplier.lead_time ?? 0 })}</td>
                  <td className={`${TD} whitespace-nowrap text-right tabular-nums`}>
                    {(supplier.min_order_quantity ?? 0).toLocaleString()} – {(supplier.max_order_quantity ?? 0).toLocaleString()}
                  </td>
                  <td className={TD}>
                    {(supplier.products ?? []).length === 0 ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {(supplier.products ?? []).slice(0, 3).map(p => (
                          <span key={p.id} className="ops-pill" data-tone="neutral">{p.name}</span>
                        ))}
                        {(supplier.products ?? []).length > 3 && (
                          <span className="ops-pill" data-tone="neutral">{t("suppliers.list.more", { count: (supplier.products ?? []).length - 3 })}</span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className={TD}>
                    <span className="ops-pill" data-tone={isActive(supplier) ? "success" : "neutral"}>
                      {isActive(supplier) ? t("suppliers.status.active") : t("suppliers.status.inactive")}
                    </span>
                  </td>
                  <td className={`${TD} whitespace-nowrap text-muted-foreground`}>{supplier.created_at ? formatDate(supplier.created_at) : "—"}</td>
                  <td className={`${TD} text-right`}>
                    <div className="flex justify-end gap-1">
                      <Button variant="text" size="icon" onClick={() => onViewSupplier(supplier)} aria-label={t("suppliers.list.view", { name: supplier.name })}>
                        <Eye />
                      </Button>
                      <Button variant="text" size="icon" onClick={() => onEditSupplier(supplier)} aria-label={t("suppliers.list.edit", { name: supplier.name })}>
                        <Pencil />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filteredSuppliers.length > 0 && <div className="px-4 pb-4">
          <PageControls page={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} label={t("ledger.pagination")}
            summary={<Trans i18nKey="ledger.summary" count={filteredSuppliers.length}
              values={{ page: currentPage, total: Math.max(totalPages, 1), count: filteredSuppliers.length }}
              components={{ strong: <span className="font-medium text-foreground" /> }} />} />
        </div>}
      </div>
    </div>
  )
}
