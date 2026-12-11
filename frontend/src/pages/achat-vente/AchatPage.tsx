import { API_BASE_URL as api_baseUrl } from "@/lib/api-client";
import { apiFetch } from "@/lib/api-client";
import { OperationsHeading, OperationsMetric, PageControls } from "@/components/operations/OperationsUI"
import { useId, useState } from "react"
import { Trans, useTranslation } from "react-i18next"
import type { SupplierFormData } from "@/types/types"
import { useAuth } from "@/contexts/auth-context"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { getBonCommandes, createBonCommande, updateBonCommande, deleteBonCommande, searchProduits, getFournisseurs, getRemboursements } from "@/services/achatVenteService"
import { ShoppingCart, Plus, RefreshCw, Clock, Truck, XCircle, MoreVertical, Eye, Trash2, Printer, CreditCard, ShieldCheck, LoaderCircle } from "lucide-react"
import type { BonCommande, CreateLigneData } from "@/types/achatVente"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { SearchBar } from "@/components/ui/search-bar"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { ProductForm } from "@/components/ProductForm"
import { SupplierForm } from "@/components/SupplierForm"
import { ConfirmDeleteDialog, DetailFacts, DocumentStatusPill, PaymentStatusPill, StatusFilter } from "@/components/achat-vente/LedgerUI"
import { OrderLines } from "@/components/achat-vente/OrderLines"
import { PAYMENT_MODES, formatAmount, formatDate, paymentModeLabel } from "@/components/achat-vente/format"
import { useFormDraft } from "@/hooks/useFormDraft"
import { useOnlineStatus } from "@/hooks/useOnlineStatus"
import { DraftNotice } from "@/components/DraftNotice"
import { hasNoProduct, isArrayOf, isNullableNumber, isOrderLine, isRecord } from "@/lib/draft-guards"

const TH = "h-10 px-3 text-left align-middle text-xs font-medium text-muted-foreground"
const TD = "px-3 py-3 align-middle"

export default function AchatPage() {
  const { t } = useTranslation()
  const formId = useId()
  const { user } = useAuth()
  const qc = useQueryClient()
  const [statusFilter, setStatusFilter] = useState<string>("")
  const [showModal, setShowModal] = useState(false)
  const [selectedOrder, setSelectedOrder] = useState<BonCommande | null>(null)
  const [searchTerm, setSearchTerm] = useState("")
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null)

  // Pagination
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 10

  // State for adding product/supplier
  const [showProductForm, setShowProductForm] = useState(false)
  const [showSupplierForm, setShowSupplierForm] = useState(false)

  // Form state
  const [lines, setLines] = useState<CreateLigneData[]>([
    { produit: null, produit_dv: null, quantite: 1, prix_unitaire: 0 }
  ])
  const [form, setForm] = useState({
    fournisseur: null as number | null,
    livraison_prevue: "" as string,
    date_commande: new Date().toISOString().split('T')[0],
    mode_paiement: "Espèces"
  })
  type PurchaseDraft = { form: typeof form; lines: CreateLigneData[] }
  const online = useOnlineStatus()
  const draft = useFormDraft<PurchaseDraft>("achat", { form, lines }, {
    active: showModal,
    isEmpty: d => !d.form.fournisseur && !d.form.livraison_prevue && d.lines.every(hasNoProduct),
    isValid: (v): v is PurchaseDraft => isRecord(v) && isRecord(v.form)
      && isNullableNumber(v.form.fournisseur) && typeof v.form.livraison_prevue === "string"
      && typeof v.form.date_commande === "string" && typeof v.form.mode_paiement === "string"
      && isArrayOf(v.lines, isOrderLine) && v.lines.length > 0,
    restore: d => { setForm(d.form); setLines(d.lines) },
  })

  // Queries
  const { data: remboursements = [] } = useQuery({
    queryKey: ["remboursements"],
    queryFn: () => getRemboursements()
  })

  const refundedOrderIds = remboursements
    .filter(r => r.source_type === 'Achat')
    .map(r => r.source_id)

  const { data: commandes = [], isLoading, refetch } = useQuery({
    queryKey: ["bon-commandes", statusFilter, refundedOrderIds],
    queryFn: () => getBonCommandes(statusFilter ? { status: statusFilter } : undefined),
    select: (data) => data.filter(c => !refundedOrderIds.includes(c.id))
  })

  const { data: fournisseurs = [] } = useQuery({ queryKey: ["fournisseurs"], queryFn: getFournisseurs })

  const { data: productsAndSubProducts = [] } = useQuery({
    queryKey: ["produits-search-combined"],
    queryFn: ({ signal }) => searchProduits("", signal)
  })

  const createMut = useMutation({
    mutationFn: createBonCommande,
    onSuccess: () => {
      toast.success(t("purchases.toasts.created"))
      qc.invalidateQueries({ queryKey: ["bon-commandes"] })
      draft.clear()
      setShowModal(false)
      resetForm()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const updateOrderMut = useMutation({
    mutationFn: ({ id, data }: { id: number; data: Partial<BonCommande> }) =>
      updateBonCommande(id, data),
    onSuccess: () => {
      toast.success(t("ledger.toasts.updated"))
      qc.invalidateQueries({ queryKey: ["bon-commandes"] })
    },
    onError: (e: Error) => toast.error(e.message)
  })

  const createProductMut = useMutation({
    mutationFn: async (data: FormData) => {
      const res = await apiFetch(`${api_baseUrl}/catalogue/products/`, {
        method: "POST",
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
        body: data
      })
      if (!res.ok) throw new Error(t("purchases.toasts.productError"))
      return res.json()
    },
    onSuccess: () => {
      toast.success(t("purchases.toasts.productCreated"))
      qc.invalidateQueries({ queryKey: ["produits-search-combined"] })
      setShowProductForm(false)
    },
    onError: (e: Error) => toast.error(e.message)
  })

  const createSupplierMut = useMutation({
    mutationFn: async (data: SupplierFormData) => {
      const res = await apiFetch(`${api_baseUrl}/catalogue/suppliers/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`
        },
        body: JSON.stringify(data)
      })
      if (!res.ok) throw new Error(t("purchases.toasts.supplierError"))
      return res.json()
    },
    onSuccess: () => {
      toast.success(t("purchases.toasts.supplierCreated"))
      qc.invalidateQueries({ queryKey: ["fournisseurs"] })
      setShowSupplierForm(false)
    },
    onError: (e: Error) => toast.error(e.message)
  })

  const deleteMut = useMutation({
    mutationFn: deleteBonCommande,
    onSuccess: () => {
      toast.success(t("ledger.toasts.deleted"))
      qc.invalidateQueries({ queryKey: ["bon-commandes"] })
      setDeleteConfirmId(null)
      setSelectedIds([])
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const resetForm = () => {
    setForm({ fournisseur: null, livraison_prevue: "", date_commande: new Date().toISOString().split('T')[0], mode_paiement: "Espèces" })
    setLines([{ produit: null, produit_dv: null, quantite: 1, prix_unitaire: 0 }])
  }

  const handleAddLine = () => setLines([...lines, { produit: null, produit_dv: null, quantite: 1, prix_unitaire: 0 }])
  const handleRemoveLine = (idx: number) => setLines(lines.filter((_, i) => i !== idx))
  const handleUpdateLine = (idx: number, data: Partial<CreateLigneData>) => {
    const newLines = [...lines]
    newLines[idx] = { ...newLines[idx], ...data }
    setLines(newLines)
  }

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.fournisseur) return toast.error(t("purchases.toasts.supplierMissing"))
    if (!form.date_commande) return toast.error(t("purchases.toasts.dateMissing"))
    if (lines.some(l => !l.produit && !l.produit_dv)) return toast.error(t("ledger.toasts.productMissing"))

    const userId = Number(user?.id)

    if (!userId) return toast.error(t("ledger.toasts.userMissing"))

    createMut.mutate({
      ...form,
      fournisseur: form.fournisseur,
      utilisateur: userId,
      livraison_prevue: form.livraison_prevue || null,
      lignes_data: lines
    })
  }

  const supplierProducts = form.fournisseur
    ? productsAndSubProducts.filter((p) =>
        p.supplier === Number(form.fournisseur) ||
        (p.supplier_ids && Array.isArray(p.supplier_ids) && p.supplier_ids.includes(Number(form.fournisseur)))
      )
    : productsAndSubProducts

  const filteredCommandes = commandes.filter(c =>
    c.numero_commande.toLowerCase().includes(searchTerm.toLowerCase()) ||
    c.fournisseur_name?.toLowerCase().includes(searchTerm.toLowerCase())
  )

  const totalPages = Math.ceil(filteredCommandes.length / itemsPerPage)
  const paginatedCommandes = filteredCommandes.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) setSelectedIds(paginatedCommandes.map(c => c.id))
    else setSelectedIds([])
  }

  const toggleSelect = (id: number) => {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }

  const totalFormAmount = lines.reduce((acc, l) => acc + (l.quantite * l.prix_unitaire), 0)
  const activeOrders = commandes.filter(c => c.status !== "Annulé")

  return (
    <div className="ops-page">
      <OperationsHeading title={t("purchases.title")} description={t("purchases.description")} actions={<>
        <Button variant="outlined" onClick={() => refetch()}>
          <RefreshCw className={isLoading ? 'animate-spin' : ''} /> {t("ledger.refresh")}
        </Button>
        <Button onClick={() => setShowModal(true)}>
          <Plus /> {t("purchases.create")}
        </Button>
      </>} />

      <div className="ops-grid" role="group" aria-label={t("purchases.metrics.label")}>
        <OperationsMetric label={t("purchases.metrics.total")} value={activeOrders.length} note={t("purchases.metrics.totalNote")} icon={<ShoppingCart />} />
        <OperationsMetric label={t("purchases.metrics.pending")} value={commandes.filter(c => c.status === "En attente").length} note={t("purchases.metrics.pendingNote")} icon={<Clock />} />
        <OperationsMetric label={t("purchases.metrics.delivered")} value={commandes.filter(c => c.status === "Livré").length} note={t("purchases.metrics.deliveredNote")} icon={<Truck />} />
        <OperationsMetric label={t("purchases.metrics.paid")}
          value={`${formatAmount(activeOrders.reduce((s, c) => s + Number(c.montant_paye), 0))} / ${formatAmount(activeOrders.reduce((s, c) => s + Number(c.montant_total), 0))}`}
          note={t("purchases.metrics.paidNote")} icon={<CreditCard />} />
      </div>

      <div className="flex flex-col items-stretch justify-between gap-3 md:flex-row md:items-center">
        <StatusFilter value={statusFilter} onChange={value => { setStatusFilter(value); setCurrentPage(1) }} label={t("purchases.filters.label")} allLabel={t("purchases.filters.all")} />
        <SearchBar label={t("purchases.search")} placeholder={t("purchases.searchPlaceholder")} value={searchTerm}
          onValueChange={value => { setSearchTerm(value); setCurrentPage(1) }} className="w-full md:w-80" />
      </div>

      <div className="ops-surface">
        <div className="ops-ledger-scroller" tabIndex={0} role="region" aria-label={t("purchases.table")}>
          <table className="ops-ledger-cards w-full text-sm">
            <thead className="border-b bg-(--md-surface-container-low)">
              <tr>
                <th className={`${TH} w-10`}>
                  <input type="checkbox" className="size-4 accent-(--md-primary)" aria-label={t("ledger.selectPage")}
                    checked={selectedIds.length === paginatedCommandes.length && paginatedCommandes.length > 0}
                    onChange={handleSelectAll} />
                </th>
                <th scope="col" className={TH}>{t("purchases.columns.reference")}</th>
                <th scope="col" className={TH}>{t("purchases.columns.supplier")}</th>
                <th scope="col" className={TH}>{t("purchases.columns.status")}</th>
                <th scope="col" className={`${TH} text-right`}>{t("purchases.columns.amount")}</th>
                <th scope="col" className={TH}>{t("purchases.columns.payment")}</th>
                <th scope="col" className={TH}>{t("purchases.columns.date")}</th>
                <th scope="col" className={`${TH} text-right`}><span className="sr-only">{t("purchases.columns.actions")}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {isLoading ? (
                <tr><td colSpan={8} className="py-16 text-center text-muted-foreground">
                  <p role="status" className="inline-flex items-center gap-2"><LoaderCircle className="h-4 w-4 animate-spin" />{t("ledger.loading")}</p>
                </td></tr>
              ) : paginatedCommandes.length === 0 ? (
                <tr><td colSpan={8} className="py-16 text-center text-muted-foreground">{t("purchases.empty")}</td></tr>
              ) : paginatedCommandes.map(c => (
                <tr key={c.id} className={selectedIds.includes(c.id) ? "bg-(--md-surface-container)" : "hover:bg-(--md-surface-container-low)"}>
                  <td data-cell="select" className={TD}>
                    <input type="checkbox" className="size-4 accent-(--md-primary)" aria-label={t("ledger.selectRow", { ref: c.numero_commande })}
                      checked={selectedIds.includes(c.id)} onChange={() => toggleSelect(c.id)} />
                  </td>
                  <td data-cell="title" className={`${TD} whitespace-nowrap font-mono font-medium`}>{c.numero_commande}</td>
                  <td data-label={t("purchases.columns.supplier")} className={`${TD} font-medium`}>{c.fournisseur_name}</td>
                  <td data-label={t("purchases.columns.status")} className={TD}><DocumentStatusPill status={c.status} /></td>
                  <td data-label={t("purchases.columns.amount")} className={`${TD} whitespace-nowrap text-right font-semibold tabular-nums`}>{formatAmount(c.montant_total)}</td>
                  <td data-label={t("purchases.columns.payment")} className={TD}><PaymentStatusPill status={c.statut_paiement} /></td>
                  <td data-label={t("purchases.columns.date")} className={`${TD} whitespace-nowrap text-muted-foreground`}>{formatDate(c.date_commande)}</td>
                  <td data-cell="actions" className={`${TD} text-right`}>
                    <div className="flex items-center justify-end gap-1">
                      <Button variant="text" size="icon" onClick={() => setSelectedOrder(c)} aria-label={t("ledger.view", { ref: c.numero_commande })}>
                        <Eye />
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="text" size="icon" aria-label={t("ledger.actions", { ref: c.numero_commande })}>
                            <MoreVertical />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                          {c.status === "En attente" && (
                            <>
                              <DropdownMenuItem onClick={() => updateOrderMut.mutate({ id: c.id, data: { statut_paiement: "Payé", montant_paye: c.montant_total } })}>
                                <CreditCard /> {t("ledger.markPaid")}
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => updateOrderMut.mutate({ id: c.id, data: { status: "Livré" } })}>
                                <ShieldCheck /> {t("ledger.markDelivered")}
                              </DropdownMenuItem>
                            </>
                          )}
                          {c.status === "Livré" && c.statut_paiement !== "Payé" && (
                            <DropdownMenuItem onClick={() => updateOrderMut.mutate({ id: c.id, data: { statut_paiement: "Payé", montant_paye: c.montant_total } })}>
                              <CreditCard /> {t("ledger.collect")}
                            </DropdownMenuItem>
                          )}
                          {c.status !== "Annulé" && (
                            <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => updateOrderMut.mutate({ id: c.id, data: { status: "Annulé" } })}>
                              <XCircle /> {t("purchases.cancel")}
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleteConfirmId(c.id)}>
                            <Trash2 /> {t("ledger.remove")}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filteredCommandes.length > 0 && <div className="px-4 pb-4">
          <PageControls page={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} label={t("ledger.pagination")}
            summary={<Trans i18nKey="ledger.summary" count={filteredCommandes.length}
              values={{ page: currentPage, total: Math.max(totalPages, 1), count: filteredCommandes.length }}
              components={{ strong: <span className="font-medium text-foreground" /> }} />} />
        </div>}
      </div>

      <Dialog open={showModal} onOpenChange={s => { if (!s) resetForm(); setShowModal(s); }}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("purchases.form.title")}</DialogTitle>
            <DialogDescription>{t("purchases.form.description")}</DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreate} className="space-y-6" noValidate>
            <DraftNotice restoredAt={draft.restoredAt} onDiscard={() => { draft.clear(); resetForm() }} />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor={`${formId}-supplier`} className="text-sm font-medium">{t("purchases.form.supplier")}</label>
                <div className="flex gap-2">
                  <NativeSelect id={`${formId}-supplier`} value={form.fournisseur || ""} onChange={e => setForm({ ...form, fournisseur: Number(e.target.value) })}>
                    <option value="">{t("purchases.form.chooseSupplier")}</option>
                    {Array.isArray(fournisseurs) && fournisseurs.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                  </NativeSelect>
                  <Button type="button" variant="outlined" size="icon" className="shrink-0" onClick={() => setShowSupplierForm(true)} aria-label={t("purchases.form.createSupplier")}>
                    <Plus />
                  </Button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor={`${formId}-date`} className="text-sm font-medium">{t("purchases.form.orderDate")}</label>
                <Input id={`${formId}-date`} type="date" required value={form.date_commande} onChange={e => setForm({ ...form, date_commande: e.target.value })} />
              </div>

              <div className="space-y-1.5">
                <label htmlFor={`${formId}-mode`} className="text-sm font-medium">{t("purchases.form.paymentMode")}</label>
                <NativeSelect id={`${formId}-mode`} value={form.mode_paiement} onChange={e => setForm({ ...form, mode_paiement: e.target.value })}>
                  {PAYMENT_MODES.map(opt => <option key={opt} value={opt}>{paymentModeLabel(t, opt)}</option>)}
                </NativeSelect>
              </div>

              <div className="space-y-1.5">
                <label htmlFor={`${formId}-delivery`} className="text-sm font-medium">{t("purchases.form.expectedDelivery")}</label>
                <Input id={`${formId}-delivery`} type="date" value={form.livraison_prevue} onChange={e => setForm({ ...form, livraison_prevue: e.target.value })} />
              </div>
            </div>

            <OrderLines lines={lines} products={supplierProducts} onAdd={handleAddLine} onRemove={handleRemoveLine} onUpdate={handleUpdateLine}
              onCreateProduct={() => setShowProductForm(true)} total={totalFormAmount} />

            <DialogFooter className="gap-2">
              <Button type="button" variant="text" onClick={() => { draft.clear(); setShowModal(false); resetForm(); }}>{t("ledger.cancel")}</Button>
              <Button type="submit" disabled={createMut.isPending || !online}>
                {createMut.isPending && <LoaderCircle className="animate-spin" />}{t("purchases.form.submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!selectedOrder} onOpenChange={s => { if (!s) setSelectedOrder(null) }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("purchases.detail.title", { ref: selectedOrder?.numero_commande ?? "" })}</DialogTitle>
            <DialogDescription>{t("purchases.detail.description")}</DialogDescription>
          </DialogHeader>
          <div className="min-w-0 space-y-6">
            <DetailFacts items={[
              { label: t("purchases.detail.supplier"), value: selectedOrder?.fournisseur_name },
              { label: t("purchases.detail.status"), value: <DocumentStatusPill status={selectedOrder?.status} /> },
              { label: t("purchases.detail.date"), value: formatDate(selectedOrder?.date_commande) },
              { label: t("purchases.detail.payment"), value: selectedOrder ? <PaymentStatusPill status={selectedOrder.statut_paiement} /> : "—" },
            ]} />
            <div className="ops-ledger-scroller rounded-lg border">
              <table className="w-full min-w-120! text-sm">
                <caption className="sr-only">{t("ledger.detail.lines")}</caption>
                <thead className="border-b bg-(--md-surface-container-low)">
                  <tr>
                    <th scope="col" className={TH}>{t("ledger.detail.product")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("ledger.detail.quantity")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("ledger.detail.unitPrice")}</th>
                    <th scope="col" className={`${TH} text-right`}>{t("ledger.detail.total")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {selectedOrder?.lignes?.map(l => (
                    <tr key={l.id}>
                      <td className={`${TD} font-medium`}>{l.product_name}</td>
                      <td className={`${TD} text-right tabular-nums`}>{l.quantite}</td>
                      <td className={`${TD} whitespace-nowrap text-right tabular-nums text-muted-foreground`}>{formatAmount(l.prix_unitaire)}</td>
                      <td className={`${TD} whitespace-nowrap text-right font-semibold tabular-nums`}>{formatAmount(l.montant_ligne)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t bg-(--md-surface-container-low)">
                  <tr>
                    <th scope="row" colSpan={3} className={`${TD} text-right font-medium text-muted-foreground`}>{t("ledger.detail.grandTotal")}</th>
                    <td className={`${TD} whitespace-nowrap text-right text-title font-semibold tabular-nums`}>{formatAmount(selectedOrder?.montant_total || 0)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outlined" onClick={() => window.print()}><Printer />{t("ledger.print")}</Button>
            <Button variant="tonal" onClick={() => setSelectedOrder(null)}>{t("ledger.close")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDeleteDialog open={!!deleteConfirmId} pending={deleteMut.isPending}
        onCancel={() => setDeleteConfirmId(null)} onConfirm={() => { if (deleteConfirmId) deleteMut.mutate(deleteConfirmId) }} />

      <Dialog open={showProductForm} onOpenChange={setShowProductForm}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <ProductForm isDialog onClose={() => setShowProductForm(false)} onSubmit={(data) => createProductMut.mutate(data)} />
        </DialogContent>
      </Dialog>

      <Dialog open={showSupplierForm} onOpenChange={setShowSupplierForm}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("suppliers.form.createTitle")}</DialogTitle>
            <DialogDescription>{t("suppliers.form.description")}</DialogDescription>
          </DialogHeader>
          <SupplierForm onCancel={() => setShowSupplierForm(false)} onSubmit={(data) => createSupplierMut.mutate(data)} />
        </DialogContent>
      </Dialog>
    </div>
  )
}
