import { useState } from "react"
import { Trans, useTranslation } from "react-i18next"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { getRemboursements, updateRemboursement, getBonCommande, getDonneeVente } from "@/services/achatVenteService"
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Eye, LoaderCircle, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SearchBar } from "@/components/ui/search-bar"
import { toast } from "sonner"
import type { Remboursement, BonCommande, DonneeVente as IVente } from "@/types/achatVente"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { OperationsHeading, OperationsMetric, PageControls } from "@/components/operations/OperationsUI"
import { DetailFacts, SegmentFilter } from "@/components/achat-vente/LedgerUI"
import { formatAmount } from "@/components/achat-vente/format"

const TH = "h-10 px-3 text-left align-middle text-xs font-medium text-muted-foreground"
const TD = "px-3 py-3 align-middle"
const PAGE_SIZE = 20

type SourceFilter = "" | "Vente" | "Achat"

export default function RemboursementsPage() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [searchTerm, setSearchTerm] = useState("")
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("")
  const [selectedRemb, setSelectedRemb] = useState<Remboursement | null>(null)
  const [sourceDetail, setSourceDetail] = useState<BonCommande | IVente | null>(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)

  const { data: remboursements = [], isLoading, refetch } = useQuery({
    queryKey: ["remboursements"],
    queryFn: () => getRemboursements(),
  })

  const updateMut = useMutation({
    mutationFn: ({ id, data }: { id: number; data: Partial<Remboursement> }) => updateRemboursement(id, data),
    onSuccess: () => {
      toast.success(t("refunds.updated"))
      qc.invalidateQueries({ queryKey: ["remboursements"] })
    },
    onError: (e: Error) => toast.error(e.message)
  })

  const filteredRemboursements = remboursements.filter(r =>
    (r.numero_transaction?.toLowerCase() || "").includes(searchTerm.toLowerCase()) &&
    (sourceFilter === "" || r.source_type === sourceFilter)
  )

  const toRefund = remboursements
    .filter(r => r.source_type === 'Vente' && r.statut_reglement === 'Non réglé')
    .reduce((s, r) => s + Number(r.montant), 0)

  const toCollect = remboursements
    .filter(r => r.source_type === 'Achat' && r.statut_reglement === 'Non réglé')
    .reduce((s, r) => s + Number(r.montant), 0)

  const totalPages = Math.ceil(filteredRemboursements.length / PAGE_SIZE)
  const paginated = filteredRemboursements.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  const handleShowDetail = async (r: Remboursement) => {
    setSelectedRemb(r)
    setLoadingDetail(true)
    try {
      if (r.source_type === 'Achat') {
        const data = await getBonCommande(r.source_id!)
        setSourceDetail(data)
      } else if (r.source_type === 'Vente') {
        const data = await getDonneeVente(r.source_id!)
        setSourceDetail(data)
      } else {
        setSourceDetail(null)
      }
    } catch {
      toast.error(t("refunds.loadError"))
    } finally {
      setLoadingDetail(false)
    }
  }

  const sourceLabel = (source: string) =>
    source === "Vente" ? t("refunds.sources.sale") : source === "Achat" ? t("refunds.sources.purchase") : source === "Retour" ? t("refunds.sources.return") : source

  const filterOptions: { value: SourceFilter; label: string }[] = [
    { value: "", label: t("refunds.filters.all") },
    { value: "Vente", label: t("refunds.filters.sale") },
    { value: "Achat", label: t("refunds.filters.purchase") },
  ]

  return (
    <div className="ops-page">
      <OperationsHeading title={t("refunds.title")} description={t("refunds.description")} actions={
        <Button variant="outlined" onClick={() => refetch()}>
          <RefreshCw className={isLoading ? "animate-spin" : ""} /> {t("ledger.refresh")}
        </Button>
      } />

      <div className="ops-grid" role="group" aria-label={t("refunds.metrics.label")}>
        <OperationsMetric label={t("refunds.metrics.toPay")} value={formatAmount(toRefund)} note={t("refunds.metrics.toPayNote")} icon={<ArrowUpRight />} />
        <OperationsMetric label={t("refunds.metrics.toCollect")} value={formatAmount(toCollect)} note={t("refunds.metrics.toCollectNote")} icon={<ArrowDownLeft />} />
      </div>

      <div className="flex flex-col items-stretch justify-between gap-3 md:flex-row md:items-center">
        <SegmentFilter value={sourceFilter} onChange={value => { setSourceFilter(value); setCurrentPage(1) }}
          label={t("refunds.filters.label")} options={filterOptions} />
        <SearchBar label={t("refunds.search")} placeholder={t("refunds.searchPlaceholder")} value={searchTerm}
          onValueChange={value => { setSearchTerm(value); setCurrentPage(1) }} className="w-full md:w-80" />
      </div>

      <div className="ops-surface">
        <div className="ops-ledger-scroller" tabIndex={0} role="region" aria-label={t("refunds.table")}>
          <table className="ops-ledger-cards w-full text-sm">
            <thead className="border-b bg-(--md-surface-container-low)">
              <tr>
                <th scope="col" className={TH}>{t("refunds.columns.source")}</th>
                <th scope="col" className={TH}>{t("refunds.columns.transaction")}</th>
                <th scope="col" className={`${TH} text-right`}>{t("refunds.columns.amount")}</th>
                <th scope="col" className={TH}>{t("refunds.columns.status")}</th>
                <th scope="col" className={`${TH} text-right`}>{t("refunds.columns.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {isLoading ? (
                <tr><td colSpan={5} className="py-16 text-center text-muted-foreground">
                  <p role="status" className="inline-flex items-center gap-2"><LoaderCircle className="h-4 w-4 animate-spin" />{t("ledger.loading")}</p>
                </td></tr>
              ) : paginated.length === 0 ? (
                <tr><td colSpan={5} className="py-16 text-center text-muted-foreground">{t("refunds.empty")}</td></tr>
              ) : paginated.map(r => (
                <tr key={r.id} className="hover:bg-(--md-surface-container-low)">
                  <td data-label={t("refunds.columns.source")} className={TD}><span className="ops-pill" data-tone="neutral">{sourceLabel(r.source_type)}</span></td>
                  <td data-cell="title" className={`${TD} whitespace-nowrap font-mono font-medium`}>{r.numero_transaction}</td>
                  <td data-label={t("refunds.columns.amount")} className={`${TD} whitespace-nowrap text-right font-semibold tabular-nums`}>{formatAmount(r.montant)}</td>
                  <td data-label={t("refunds.columns.status")} className={TD}>
                    <span className="ops-pill" data-tone={r.statut_reglement === 'Réglé' ? "success" : "danger"}>
                      {r.statut_reglement === 'Réglé' ? t("refunds.status.settled") : t("refunds.status.unsettled")}
                    </span>
                  </td>
                  <td data-cell="footer" className={`${TD} text-right`}>
                    <div className="flex items-center justify-end gap-2">
                      {r.statut_reglement !== 'Réglé' ? (
                        <Button variant="outlined" size="sm" disabled={updateMut.isPending}
                          aria-label={t("refunds.settleLabel", { ref: r.numero_transaction })}
                          onClick={() => updateMut.mutate({ id: r.id, data: { statut_reglement: 'Réglé' } })}>
                          {t("refunds.settle")}
                        </Button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-(--md-success)">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />{t("refunds.settled")}
                        </span>
                      )}
                      <Button variant="text" size="icon" onClick={() => handleShowDetail(r)}
                        aria-label={t("refunds.viewSource", { ref: r.numero_transaction })}>
                        <Eye />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filteredRemboursements.length > 0 && <div className="px-4 pb-4">
          <PageControls page={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} label={t("ledger.pagination")}
            summary={<Trans i18nKey="ledger.summary" count={filteredRemboursements.length}
              values={{ page: currentPage, total: Math.max(totalPages, 1), count: filteredRemboursements.length }}
              components={{ strong: <span className="font-medium text-foreground" /> }} />} />
        </div>}
      </div>

      <Dialog open={!!selectedRemb} onOpenChange={s => { if (!s) { setSelectedRemb(null); setSourceDetail(null); } }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("refunds.detail.title")}</DialogTitle>
            <DialogDescription>{t("refunds.detail.description")}</DialogDescription>
          </DialogHeader>
          <div className="min-w-0 space-y-6">
            {loadingDetail ? (
              <p role="status" className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
                <LoaderCircle className="h-4 w-4 animate-spin" />{t("ledger.loading")}
              </p>
            ) : !sourceDetail ? (
              <p role="alert" className="rounded-(--md-radius-md) bg-(--md-error-container) px-4 py-3 text-sm text-(--md-on-error-container)">
                {t("refunds.detail.unavailable")}
              </p>
            ) : (
              <>
                <DetailFacts items={[
                  { label: t("refunds.detail.reference"), value: <span className="font-mono">{"numero_commande" in sourceDetail ? sourceDetail.numero_commande : sourceDetail.numero_vente}</span> },
                  { label: t("refunds.detail.reason"), value: selectedRemb?.raison || "—" },
                ]} />
                <div className="ops-ledger-scroller rounded-lg border">
                  <table className="w-full min-w-120! text-sm">
                    <caption className="sr-only">{t("ledger.detail.lines")}</caption>
                    <thead className="border-b bg-(--md-surface-container-low)">
                      <tr>
                        <th scope="col" className={TH}>{t("ledger.detail.product")}</th>
                        <th scope="col" className={`${TH} text-right`}>{t("ledger.detail.quantity")}</th>
                        <th scope="col" className={`${TH} text-right`}>{t("ledger.detail.total")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {sourceDetail.lignes?.map(l => (
                        <tr key={l.id}>
                          <td className={`${TD} font-medium`}>{("produit_name" in l && l.produit_name) || ("product_name" in l && l.product_name)}</td>
                          <td className={`${TD} text-right tabular-nums`}>{l.quantite}</td>
                          <td className={`${TD} whitespace-nowrap text-right font-semibold tabular-nums`}>{formatAmount(l.montant_ligne)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t bg-(--md-surface-container-low)">
                      <tr>
                        <th scope="row" colSpan={2} className={`${TD} text-right font-medium text-muted-foreground`}>{t("refunds.detail.grandTotal")}</th>
                        <td className={`${TD} whitespace-nowrap text-right text-title font-semibold tabular-nums`}>{formatAmount(sourceDetail.montant_total)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </>
            )}
          </div>
          <DialogFooter>
            <Button variant="tonal" onClick={() => setSelectedRemb(null)}>{t("ledger.close")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
