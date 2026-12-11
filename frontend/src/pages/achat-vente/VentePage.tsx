import { useId, useState } from "react"
import { Trans, useTranslation } from "react-i18next"
import { OperationsHeading, OperationsMetric, PageControls } from "@/components/operations/OperationsUI"
import { useAuth } from "@/contexts/auth-context"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { getDonneeVentes, createDonneeVente, searchProduits, updateDonneeVente, deleteDonneeVente, getRemboursements } from "@/services/achatVenteService"
import { Banknote, ShoppingBag, RefreshCw, Plus, Eye, Trash2, Printer, CreditCard, Ban, MoreVertical, TrendingUp, Clock, ShieldCheck, LoaderCircle, AlertTriangle } from "lucide-react";
import type { DonneeVente, CreateLigneVenteData } from "@/types/achatVente"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { SearchBar } from "@/components/ui/search-bar"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { ConfirmDeleteDialog, DetailFacts, DocumentStatusPill, PaymentStatusPill, StatusFilter } from "@/components/achat-vente/LedgerUI"
import { OrderLines } from "@/components/achat-vente/OrderLines"
import { PAYMENT_MODES, formatAmount, formatDate, paymentModeLabel } from "@/components/achat-vente/format"
import { useFormDraft } from "@/hooks/useFormDraft"
import { useOnlineStatus } from "@/hooks/useOnlineStatus"
import { DraftNotice } from "@/components/DraftNotice"
import { hasNoProduct, isArrayOf, isOrderLine, isRecord } from "@/lib/draft-guards"

/** Valeurs envoyées à l'API ; libellés sous sales.segments / sales.types. */
const SEGMENTS = ["Particulier", "Professionnel", "Grossiste", "VIP/Fidélisé"]
const SALE_TYPES = ["Normal", "Crédit"]

const TH = "h-10 px-3 text-left align-middle text-xs font-medium text-muted-foreground"
const TD = "px-3 py-3 align-middle"

export default function VentePage() {
  const { t } = useTranslation()
  const formId = useId()
  const { user } = useAuth()
  const qc = useQueryClient()
  const [showModal, setShowModal] = useState(false)
  const [selectedSale, setSelectedSale] = useState<DonneeVente | null>(null)
  const [searchTerm, setSearchTerm] = useState("")
  const [statusFilter, setStatusFilter] = useState<string>("")
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null)

  // Pagination
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 10

  // Queries
  const { data: remboursements = [] } = useQuery({
    queryKey: ["remboursements"],
    queryFn: () => getRemboursements()
  })
  const refundedSaleIds = remboursements.filter(r => r.source_type === 'Vente').map(r => r.source_id)

  const { data: ventes = [], isLoading, refetch } = useQuery({
    queryKey: ["donnee-ventes", statusFilter, refundedSaleIds],
    queryFn: () => getDonneeVentes(statusFilter ? { status: statusFilter } : undefined),
    select: (data) => data.filter(v => !refundedSaleIds.includes(v.id))
  })

  const { data: productsAndSubProducts = [] } = useQuery({
    queryKey: ["produits-search-combined"],
    queryFn: ({ signal }) => searchProduits("", signal)
  })

  // Form state
  const [lines, setLines] = useState<CreateLigneVenteData[]>([
    { produit: null, produit_dv: null, quantite: 1, prix_unitaire: 0, remise_applique: 0 }
  ])
  const [form, setForm] = useState({
    segment_clientele: "Particulier",
    mode_paiement: "Espèces",
    type_vente: "Normal",
    delai_paiement: "" as string
  })
  type SaleDraft = { form: typeof form; lines: CreateLigneVenteData[] }
  const online = useOnlineStatus()
  const draft = useFormDraft<SaleDraft>("vente", { form, lines }, {
    active: showModal,
    isEmpty: d => !d.form.delai_paiement && d.lines.every(hasNoProduct),
    isValid: (v): v is SaleDraft => isRecord(v) && isRecord(v.form)
      && typeof v.form.segment_clientele === "string" && typeof v.form.mode_paiement === "string"
      && typeof v.form.type_vente === "string" && typeof v.form.delai_paiement === "string"
      && isArrayOf(v.lines, isOrderLine) && v.lines.length > 0,
    restore: d => { setForm(d.form); setLines(d.lines) },
  })

  const createMut = useMutation({
    mutationFn: createDonneeVente,
    onSuccess: () => {
      toast.success(t("sales.toasts.created"))
      qc.invalidateQueries({ queryKey: ["donnee-ventes"] })
      draft.clear()
      setShowModal(false)
      resetForm()
    },
    onError: (e: Error) => toast.error(e.message)
  })

  const resetForm = () => {
    setLines([{ produit: null, produit_dv: null, quantite: 1, prix_unitaire: 0, remise_applique: 0 }])
    setForm({ segment_clientele: "Particulier", mode_paiement: "Espèces", type_vente: "Normal", delai_paiement: "" })
  }

  const deleteMut = useMutation({
    mutationFn: deleteDonneeVente,
    onSuccess: () => {
      toast.success(t("ledger.toasts.deleted"))
      qc.invalidateQueries({ queryKey: ["donnee-ventes"] })
      setDeleteConfirmId(null)
      setSelectedIds([])
    }
  })

  const updateSaleMut = useMutation({
    mutationFn: ({ id, data }: { id: number; data: Parameters<typeof updateDonneeVente>[1] & { montant_paye?: string } }) =>
      updateDonneeVente(id, data),
    onSuccess: () => {
      toast.success(t("ledger.toasts.updated"))
      qc.invalidateQueries({ queryKey: ["donnee-ventes"] })
    },
    onError: (e: Error) => toast.error(e.message)
  })

  const handleAddLine = () => setLines([...lines, { produit: null, produit_dv: null, quantite: 1, prix_unitaire: 0, remise_applique: 0 }])
  const handleRemoveLine = (idx: number) => setLines(lines.filter((_, i) => i !== idx))
  const handleUpdateLine = (idx: number, data: Partial<CreateLigneVenteData>) => {
    const newLines = [...lines]
    newLines[idx] = { ...newLines[idx], ...data }
    setLines(newLines)
  }

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault()
    if (lines.some(l => !l.produit && !l.produit_dv)) return toast.error(t("ledger.toasts.productMissing"))

    // Credit constraints
    if (form.type_vente === "Crédit") {
      if (form.segment_clientele !== "VIP/Fidélisé") {
        return toast.error(t("sales.toasts.creditVipOnly"))
      }
      if (!form.delai_paiement) {
        return toast.error(t("sales.toasts.creditDueMissing"))
      }
    }

    const userId = Number(user?.id)

    if (!userId) return toast.error(t("ledger.toasts.userMissing"))

    // Stock validation before mutating
    for (const l of lines) {
      const selected = productsAndSubProducts.find((p) => l.produit_dv ? (p.is_deriv && p.id === l.produit_dv) : (!p.is_deriv && p.id === l.produit));
      if (selected && selected.stock !== undefined) {
        if (l.quantite > selected.stock) {
          return toast.error(t("sales.toasts.insufficientStock", { name: selected.name, available: selected.stock, requested: l.quantite }));
        }
      }
    }

    createMut.mutate({
      ...form,
      utilisateur: userId,
      lignes_data: lines,
      delai_paiement: form.type_vente === "Crédit" ? form.delai_paiement : null
    })
  }

  const activeVentes = ventes.filter(v => v.status !== "Annulé")
  const totalRevenu = activeVentes.reduce((s, v) => s + Number(v.montant_total), 0)
  const amountPaid = activeVentes.reduce((s, v) => s + Number(v.montant_paye || 0), 0)

  const creditVentes = ventes.filter(v => v.type_vente === "Crédit" && v.status !== "Annulé")
  const totalCreditAmount = creditVentes.reduce((s, v) => s + Number(v.montant_total), 0)
  const totalCreditPaid = creditVentes.reduce((s, v) => s + Number(v.montant_paye), 0)

  const filteredVentes = ventes.filter(v =>
    (v.numero_vente?.toLowerCase() || "").includes(searchTerm.toLowerCase())
  )

  const totalPages = Math.ceil(filteredVentes.length / itemsPerPage)
  const paginatedVentes = filteredVentes.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) setSelectedIds(paginatedVentes.map(v => v.id))
    else setSelectedIds([])
  }

  const toggleSelect = (id: number) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }

  const canChangeStatus = (v: DonneeVente) => {
    if (v.status === "Annulé") return false;
    if (v.statut_paiement === "Payé" && v.status === "Livré") return false;
    if (!v.delai_paiement) return true;
    return new Date() <= new Date(v.delai_paiement);
  }

  const totalFormAmount = lines.reduce((acc, l) => acc + (l.quantite * l.prix_unitaire - (l.remise_applique || 0)), 0)
  const segmentLabel = (value: string) => SEGMENTS.includes(value) ? t(`sales.segments.${value}`) : value
  const typeLabel = (value: string) => SALE_TYPES.includes(value) ? t(`sales.types.${value}`) : value
  const reference = (v: DonneeVente) => v.numero_vente || `VT-${v.id}`
  const creditNotAllowed = form.type_vente === "Crédit" && form.segment_clientele !== "VIP/Fidélisé"

  return (
    <div className="ops-page">
      <OperationsHeading title={t("sales.title")} description={t("sales.description")} actions={<>
        <Button variant="outlined" onClick={() => refetch()}>
          <RefreshCw className={isLoading ? 'animate-spin' : ''} /> {t("ledger.refresh")}
        </Button>
        <Button onClick={() => setShowModal(true)}>
          <Plus /> {t("sales.create")}
        </Button>
      </>} />

      <div className="ops-grid" role="group" aria-label={t("sales.metrics.label")}>
        <OperationsMetric label={t("sales.metrics.total")} value={activeVentes.length} note={t("sales.metrics.totalNote")} icon={<ShoppingBag />} />
        <OperationsMetric label={t("sales.metrics.collected")} value={formatAmount(amountPaid)} note={t("sales.metrics.collectedNote", { total: formatAmount(totalRevenu) })} icon={<Banknote />} />
        <OperationsMetric label={t("sales.metrics.credit")} value={formatAmount(totalCreditAmount)} note={t("sales.metrics.creditNote", { count: creditVentes.length })} icon={<Clock />} />
        <OperationsMetric label={t("sales.metrics.outstanding")} value={formatAmount(totalCreditAmount - totalCreditPaid)} note={t("sales.metrics.outstandingNote")} icon={<TrendingUp />} />
      </div>

      <div className="flex flex-col items-stretch justify-between gap-3 md:flex-row md:items-center">
        <StatusFilter value={statusFilter} onChange={value => { setStatusFilter(value); setCurrentPage(1) }} label={t("sales.filters.label")} allLabel={t("sales.filters.all")} />
        <SearchBar label={t("sales.search")} placeholder={t("sales.searchPlaceholder")} value={searchTerm}
          onValueChange={value => { setSearchTerm(value); setCurrentPage(1) }} className="w-full md:w-80" />
      </div>

      <div className="ops-surface">
        <div className="ops-ledger-scroller" tabIndex={0} role="region" aria-label={t("sales.table")}>
          <table className="ops-ledger-cards w-full text-sm">
            <thead className="border-b bg-(--md-surface-container-low)">
              <tr>
                <th className={`${TH} w-10`}>
                  <input type="checkbox" className="size-4 accent-(--md-primary)" aria-label={t("ledger.selectPage")}
                    checked={selectedIds.length === paginatedVentes.length && paginatedVentes.length > 0}
                    onChange={handleSelectAll} />
                </th>
                <th scope="col" className={TH}>{t("sales.columns.reference")}</th>
                <th scope="col" className={TH}>{t("sales.columns.status")}</th>
                <th scope="col" className={`${TH} text-right`}>{t("sales.columns.amount")}</th>
                <th scope="col" className={TH}>{t("sales.columns.payment")}</th>
                <th scope="col" className={TH}>{t("sales.columns.mode")}</th>
                <th scope="col" className={TH}>{t("sales.columns.customer")}</th>
                <th scope="col" className={TH}>{t("sales.columns.due")}</th>
                <th scope="col" className={TH}>{t("sales.columns.date")}</th>
                <th scope="col" className={`${TH} text-right`}><span className="sr-only">{t("sales.columns.actions")}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {isLoading ? (
                <tr><td colSpan={10} className="py-16 text-center text-muted-foreground">
                  <p role="status" className="inline-flex items-center gap-2"><LoaderCircle className="h-4 w-4 animate-spin" />{t("ledger.loading")}</p>
                </td></tr>
              ) : paginatedVentes.length === 0 ? (
                <tr><td colSpan={10} className="py-16 text-center text-muted-foreground">{t("sales.empty")}</td></tr>
              ) : paginatedVentes.map(v => {
                const overdue = !!v.delai_paiement && new Date(v.delai_paiement) < new Date()
                return (
                  <tr key={v.id} className={selectedIds.includes(v.id) ? "bg-(--md-surface-container)" : "hover:bg-(--md-surface-container-low)"}>
                    <td data-cell="select" className={TD}>
                      <input type="checkbox" className="size-4 accent-(--md-primary)" aria-label={t("ledger.selectRow", { ref: reference(v) })}
                        checked={selectedIds.includes(v.id)} onChange={() => toggleSelect(v.id)} />
                    </td>
                    <td data-cell="title" className={`${TD} whitespace-nowrap font-mono font-medium`}>{reference(v)}</td>
                    <td data-label={t("sales.columns.status")} className={TD}><DocumentStatusPill status={v.status} /></td>
                    <td data-label={t("sales.columns.amount")} className={`${TD} whitespace-nowrap text-right font-semibold tabular-nums`}>{formatAmount(v.montant_total)}</td>
                    <td data-label={t("sales.columns.payment")} className={TD}><PaymentStatusPill status={v.statut_paiement} /></td>
                    <td data-label={t("sales.columns.mode")} className={`${TD} whitespace-nowrap`}>{paymentModeLabel(t, v.mode_paiement)}</td>
                    <td data-label={t("sales.columns.customer")} className={`${TD} text-muted-foreground`}>{segmentLabel(v.segment_clientele)}</td>
                    <td data-label={t("sales.columns.due")} className={`${TD} whitespace-nowrap`}>
                      {v.delai_paiement ? (
                        overdue
                          ? <span className="ops-pill gap-1 [&_svg]:size-3" data-tone="danger"><AlertTriangle />{formatDate(v.delai_paiement)}<span className="sr-only"> · {t("sales.overdue")}</span></span>
                          : <span className="inline-flex items-center gap-1 tabular-nums"><Clock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />{formatDate(v.delai_paiement)}</span>
                      ) : "—"}
                    </td>
                    <td data-label={t("sales.columns.date")} className={`${TD} whitespace-nowrap text-muted-foreground`}>{formatDate(v.date_vente)}</td>
                    <td data-cell="actions" className={`${TD} text-right`}>
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="text" size="icon" onClick={() => setSelectedSale(v)} aria-label={t("ledger.view", { ref: reference(v) })}>
                          <Eye />
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="text" size="icon" aria-label={t("ledger.actions", { ref: reference(v) })}>
                              <MoreVertical />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-56">
                            {v.status !== "Annulé" && (
                              <>
                                {/* Paiement / livraison selon canChangeStatus */}
                                {canChangeStatus(v) && (
                                  <>
                                    {v.statut_paiement !== "Payé" && (
                                      <DropdownMenuItem onClick={() => updateSaleMut.mutate({ id: v.id, data: { statut_paiement: "Payé", montant_paye: v.montant_total } })}>
                                        <CreditCard /> {t("ledger.markPaid")}
                                      </DropdownMenuItem>
                                    )}
                                    {v.status !== "Livré" && (
                                      <DropdownMenuItem onClick={() => updateSaleMut.mutate({ id: v.id, data: { status: "Livré" } })}>
                                        <ShieldCheck /> {t("ledger.markDelivered")}
                                      </DropdownMenuItem>
                                    )}
                                  </>
                                )}
                                {/* Annulation : toujours possible si non annulée */}
                                <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => updateSaleMut.mutate({ id: v.id, data: { status: "Annulé" } })}>
                                  <Ban /> {t("sales.cancel")}
                                </DropdownMenuItem>
                              </>
                            )}
                            {v.status === "Annulé" && (
                              <DropdownMenuItem disabled>{t("sales.alreadyCancelled")}</DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleteConfirmId(v.id)}>
                              <Trash2 /> {t("ledger.remove")}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {filteredVentes.length > 0 && <div className="px-4 pb-4">
          <PageControls page={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} label={t("ledger.pagination")}
            summary={<Trans i18nKey="ledger.summary" count={filteredVentes.length}
              values={{ page: currentPage, total: Math.max(totalPages, 1), count: filteredVentes.length }}
              components={{ strong: <span className="font-medium text-foreground" /> }} />} />
        </div>}
      </div>

      <Dialog open={showModal} onOpenChange={s => { if (!s) resetForm(); setShowModal(s); }}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("sales.form.title")}</DialogTitle>
            <DialogDescription>{t("sales.form.description")}</DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreate} className="space-y-6" noValidate>
            <DraftNotice restoredAt={draft.restoredAt} onDiscard={() => { draft.clear(); resetForm() }} />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor={`${formId}-segment`} className="text-sm font-medium">{t("sales.form.segment")}</label>
                <NativeSelect id={`${formId}-segment`} value={form.segment_clientele} onChange={e => setForm({ ...form, segment_clientele: e.target.value })}>
                  {SEGMENTS.map(value => <option key={value} value={value}>{segmentLabel(value)}</option>)}
                </NativeSelect>
              </div>

              <div className="space-y-1.5">
                <label htmlFor={`${formId}-type`} className="text-sm font-medium">{t("sales.form.type")}</label>
                <NativeSelect id={`${formId}-type`} value={form.type_vente} onChange={e => setForm({ ...form, type_vente: e.target.value })}
                  aria-invalid={creditNotAllowed || undefined} aria-describedby={creditNotAllowed ? `${formId}-credit-hint` : undefined}>
                  {SALE_TYPES.map(value => <option key={value} value={value}>{typeLabel(value)}</option>)}
                </NativeSelect>
                {creditNotAllowed && <p id={`${formId}-credit-hint`} className="text-sm text-destructive">{t("sales.form.creditHint")}</p>}
              </div>

              <div className="space-y-1.5">
                <label htmlFor={`${formId}-mode`} className="text-sm font-medium">{t("sales.form.paymentMode")}</label>
                <NativeSelect id={`${formId}-mode`} value={form.mode_paiement} onChange={e => setForm({ ...form, mode_paiement: e.target.value })}>
                  {PAYMENT_MODES.map(opt => <option key={opt} value={opt}>{paymentModeLabel(t, opt)}</option>)}
                </NativeSelect>
              </div>

              {form.type_vente === "Crédit" && (
                <div className="space-y-1.5">
                  <label htmlFor={`${formId}-due`} className="text-sm font-medium">{t("sales.form.dueDate")}</label>
                  <Input id={`${formId}-due`} type="date" required value={form.delai_paiement} onChange={e => setForm({ ...form, delai_paiement: e.target.value })} />
                </div>
              )}
            </div>

            <OrderLines lines={lines} products={productsAndSubProducts} onAdd={handleAddLine} onRemove={handleRemoveLine} onUpdate={handleUpdateLine}
              showStock total={totalFormAmount} />

            <DialogFooter className="gap-2">
              <Button type="button" variant="text" onClick={() => { draft.clear(); setShowModal(false); resetForm(); }}>{t("ledger.cancel")}</Button>
              <Button type="submit" disabled={createMut.isPending || !online}>
                {createMut.isPending && <LoaderCircle className="animate-spin" />}{t("sales.form.submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!selectedSale} onOpenChange={s => { if (!s) setSelectedSale(null) }}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t("sales.detail.title", { ref: selectedSale ? reference(selectedSale) : "" })}</DialogTitle>
            <DialogDescription>{t("sales.detail.description")}</DialogDescription>
          </DialogHeader>
          <div className="min-w-0 space-y-6">
            <DetailFacts items={[
              { label: t("sales.detail.customer"), value: selectedSale ? segmentLabel(selectedSale.segment_clientele) : "—" },
              { label: t("sales.detail.type"), value: selectedSale ? typeLabel(selectedSale.type_vente) : "—" },
              { label: t("sales.detail.date"), value: formatDate(selectedSale?.date_vente) },
              { label: t("sales.detail.user"), value: selectedSale?.utilisateur_name },
            ]} />
            <div className="ops-ledger-scroller rounded-lg border">
              <table className="w-full min-w-120! text-sm">
                <caption className="sr-only">{t("ledger.detail.lines")}</caption>
                <thead className="border-b bg-(--md-surface-container-low)">
                  <tr>
                    <th scope="col" className={TH}>{t("ledger.detail.product")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("ledger.detail.unitPrice")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("ledger.detail.quantity")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("ledger.detail.total")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {selectedSale?.lignes?.map(l => (
                    <tr key={l.id}>
                      <td className={`${TD} font-medium`}>{l.produit_name}</td>
                      <td className={`${TD} whitespace-nowrap text-right tabular-nums text-muted-foreground`}>{formatAmount(l.prix_unitaire)}</td>
                      <td className={`${TD} text-right tabular-nums`}>{l.quantite}</td>
                      <td className={`${TD} whitespace-nowrap text-right font-semibold tabular-nums`}>{formatAmount(l.montant_ligne)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outlined" onClick={() => window.print()}><Printer />{t("ledger.print")}</Button>
            <Button variant="tonal" onClick={() => setSelectedSale(null)}>{t("ledger.close")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDeleteDialog open={!!deleteConfirmId} pending={deleteMut.isPending}
        onCancel={() => setDeleteConfirmId(null)} onConfirm={() => { if (deleteConfirmId) deleteMut.mutate(deleteConfirmId) }} />
    </div>
  )
}
