import { useState } from "react"
import { Trans, useTranslation } from "react-i18next"
import { useQuery } from "@tanstack/react-query"
import { getMouvements, getRemboursements } from "@/services/achatVenteService"
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, LoaderCircle, Package, RefreshCw, RotateCcw, Zap } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SearchBar } from "@/components/ui/search-bar"
import { OperationsHeading, OperationsMetric, PageControls } from "@/components/operations/OperationsUI"
import { SegmentFilter } from "@/components/achat-vente/LedgerUI"
import { formatAmount, formatDateTime } from "@/components/achat-vente/format"

const TH = "h-10 px-3 text-left align-middle text-xs font-medium text-muted-foreground"
const TD = "px-3 py-3 align-middle"
const PAGE_SIZE = 20

type TypeFilter = "" | "IN" | "OUT" | "REFUND"

export default function MouvementsPage() {
  const { t } = useTranslation()
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("")
  const [searchTerm, setSearchTerm] = useState("")
  const [currentPage, setCurrentPage] = useState(1)

  const params = typeFilter && typeFilter !== "REFUND" ? { movement_type: typeFilter } : undefined
  const { data: allMouvements = [], isLoading: isLoadingMvmts, refetch: refetchMvmts } = useQuery({
    queryKey: ["mouvements", typeFilter],
    queryFn: () => getMouvements(params),
  })

  const { data: allRemboursements = [], isLoading: isLoadingRefunds, refetch: refetchRefunds } = useQuery({
    queryKey: ["remboursements"],
    queryFn: () => getRemboursements(),
  })

  const isLoading = isLoadingMvmts || isLoadingRefunds
  const refetch = () => { refetchMvmts(); refetchRefunds(); }

  // Fusionner et normaliser pour l'affichage
  const refundProduct = t("transactions.refundProduct")
  const combinedTransactions = [
    ...allMouvements.map(m => ({ ...m, isRefund: false as const })),
    ...allRemboursements.map(r => ({
      id: `refund-${r.id}`,
      timestamp: r.date_remboursement,
      movement_type: r.source_type === "Achat" ? "REFUND_IN" : "REFUND_OUT",
      produit_name: refundProduct,
      produit_display_name: refundProduct,
      produit_dv_name: "",
      quantity: 0,
      reason: r.raison,
      referrence: r.numero_transaction,
      montant: r.montant,
      isRefund: true as const,
      source_type: r.source_type
    }))
  ].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())

  const filteredMouvements = combinedTransactions.filter(m => {
    const matchesSearch =
      (m.produit_display_name || m.produit_name || m.produit_dv_name || "").toLowerCase().includes(searchTerm.toLowerCase()) ||
      (m.reason || "").toLowerCase().includes(searchTerm.toLowerCase()) ||
      (m.referrence || "").toLowerCase().includes(searchTerm.toLowerCase())

    if (typeFilter === "REFUND") return m.isRefund && matchesSearch
    if (typeFilter === "IN") return !m.isRefund && m.movement_type === "IN" && matchesSearch
    if (typeFilter === "OUT") return !m.isRefund && m.movement_type === "OUT" && matchesSearch

    return matchesSearch
  })

  const totalIn = allMouvements.filter(m => m.movement_type === "IN").length
  const totalOut = allMouvements.filter(m => m.movement_type === "OUT").length

  const totalPages = Math.ceil(filteredMouvements.length / PAGE_SIZE)
  const paginated = filteredMouvements.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  const filterOptions: { value: TypeFilter; label: string }[] = [
    { value: "", label: t("transactions.filters.all") },
    { value: "IN", label: t("transactions.filters.in") },
    { value: "OUT", label: t("transactions.filters.out") },
    { value: "REFUND", label: t("transactions.filters.refund") },
  ]

  return (
    <div className="ops-page">
      <OperationsHeading title={t("transactions.title")} description={t("transactions.description")} actions={
        <Button variant="outlined" onClick={() => refetch()}>
          <RefreshCw className={isLoading ? "animate-spin" : ""} /> {t("ledger.refresh")}
        </Button>
      } />

      <div className="ops-grid" role="group" aria-label={t("transactions.metrics.label")}>
        <OperationsMetric label={t("transactions.metrics.filtered")} value={filteredMouvements.length} note={t("transactions.metrics.filteredNote")} icon={<ArrowLeftRight />} />
        <OperationsMetric label={t("transactions.metrics.in")} value={totalIn} note={t("transactions.metrics.inNote")} icon={<ArrowDownLeft />} />
        <OperationsMetric label={t("transactions.metrics.out")} value={totalOut} note={t("transactions.metrics.outNote")} icon={<ArrowUpRight />} />
        <OperationsMetric label={t("transactions.metrics.refunds")} value={allRemboursements.length} note={t("transactions.metrics.refundsNote")} icon={<RotateCcw />} />
      </div>

      <div className="flex flex-col items-stretch justify-between gap-3 md:flex-row md:items-center">
        <SegmentFilter value={typeFilter} onChange={value => { setTypeFilter(value); setCurrentPage(1) }}
          label={t("transactions.filters.label")} options={filterOptions} />
        <SearchBar label={t("transactions.search")} placeholder={t("transactions.searchPlaceholder")} value={searchTerm}
          onValueChange={value => { setSearchTerm(value); setCurrentPage(1) }} className="w-full md:w-80" />
      </div>

      <div className="ops-surface">
        <div className="ops-ledger-scroller" tabIndex={0} role="region" aria-label={t("transactions.table")}>
          <table className="ops-ledger-cards w-full text-sm">
            <thead className="border-b bg-(--md-surface-container-low)">
              <tr>
                <th scope="col" className={TH}>{t("transactions.columns.date")}</th>
                <th scope="col" className={TH}>{t("transactions.columns.type")}</th>
                <th scope="col" className={TH}>{t("transactions.columns.product")}</th>
                <th scope="col" className={`${TH} text-right`}>{t("transactions.columns.quantity")}</th>
                <th scope="col" className={TH}>{t("transactions.columns.reason")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {isLoading ? (
                <tr><td colSpan={5} className="py-16 text-center text-muted-foreground">
                  <p role="status" className="inline-flex items-center gap-2"><LoaderCircle className="h-4 w-4 animate-spin" />{t("ledger.loading")}</p>
                </td></tr>
              ) : paginated.length === 0 ? (
                <tr><td colSpan={5} className="py-16 text-center text-muted-foreground">{t("transactions.empty")}</td></tr>
              ) : paginated.map(m => (
                <tr key={m.id} className="hover:bg-(--md-surface-container-low)">
                  <td data-label={t("transactions.columns.date")} className={`${TD} whitespace-nowrap text-muted-foreground`}>{formatDateTime(m.timestamp)}</td>
                  <td data-label={t("transactions.columns.type")} className={TD}>
                    <div className="flex flex-col items-start gap-1">
                      {m.isRefund ? (
                        <span className="ops-pill" data-tone="warning">
                          {m.source_type === "Achat" ? t("transactions.types.refundCollect") : t("transactions.types.refundPay")}
                        </span>
                      ) : m.movement_type === "IN" ? (
                        <span className="ops-pill" data-tone="success">{t("transactions.types.in")}</span>
                      ) : m.movement_type === "OUT" ? (
                        <span className="ops-pill" data-tone="danger">{t("transactions.types.out")}</span>
                      ) : (
                        <span className="ops-pill" data-tone="neutral">{m.movement_type}</span>
                      )}
                      {/* Indicateur vente à crédit */}
                      {!m.isRefund && m.movement_type === "OUT" && m.notes === "Crédit" && (
                        <span className="ops-pill gap-1 [&_svg]:size-3" data-tone="neutral"><Zap />{t("transactions.credit")}</span>
                      )}
                    </div>
                  </td>
                  <td data-cell="title" className={TD}>
                    <div className="flex items-center gap-2 font-medium">
                      {m.isRefund
                        ? <RotateCcw className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        : <Package className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                      {m.produit_display_name || m.produit_name || m.produit_dv_name || `#${!m.isRefund ? m.produit || m.produit_dv || '?' : '?'}`}
                    </div>
                  </td>
                  <td data-label={t("transactions.columns.quantity")} className={`${TD} whitespace-nowrap text-right font-semibold tabular-nums`}>
                    {m.isRefund ? (
                      formatAmount(m.montant)
                    ) : (
                      <span className="ops-delta" data-direction={m.movement_type === "IN" ? "in" : "out"}>
                        {m.movement_type === "IN" ? "+" : "-"}{m.quantity}
                      </span>
                    )}
                  </td>
                  <td data-label={t("transactions.columns.reason")} className={TD}>
                    <div className="max-w-60">
                      <p className="truncate">{m.reason || "—"}</p>
                      <p className="truncate font-mono text-xs text-muted-foreground">{m.referrence || t("transactions.noReference")}</p>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filteredMouvements.length > 0 && <div className="px-4 pb-4">
          <PageControls page={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} label={t("ledger.pagination")}
            summary={<Trans i18nKey="ledger.summary" count={filteredMouvements.length}
              values={{ page: currentPage, total: Math.max(totalPages, 1), count: filteredMouvements.length }}
              components={{ strong: <span className="font-medium text-foreground" /> }} />} />
        </div>}
      </div>
    </div>
  )
}
