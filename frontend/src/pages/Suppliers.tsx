import { useState, useEffect, useMemo, useCallback, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { useSupplier } from "@/hooks/useSupplier"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { LoaderCircle, Plus, Upload } from "lucide-react"
import { SupplierForm } from "@/components/SupplierForm"
import { useToast } from "@/components/ui/use-toast"
import { Supplier, SupplierFormData } from "@/types/types"
import { SupplierAnalytics } from "@/components/suppliers/SupplierAnalytics"
import { SupplierMetrics } from "@/components/suppliers/SupplierMetrics"
import { SupplierStats } from "@/components/suppliers/SupplierStats"
import { transformSupplier } from "@/components/suppliers/transformSupplier"
import { ImportSupplierForm } from "@/components/ImportSupplierForm"
import { OperationsHeading } from "@/components/operations/OperationsUI"
import { formatDate } from "@/components/achat-vente/format"

function Fact({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "space-y-1 sm:col-span-2" : "space-y-1"}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  )
}

export default function Suppliers() {
  const { t } = useTranslation()
  const [analyticsSearch, setAnalyticsSearch] = useState("")
  const [metricsSearch, setMetricsSearch] = useState("")
  const [selectedSupplier, setSelectedSupplier] = useState<string>("all")
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [searchTerm, setSearchTerm] = useState("")
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [isViewOpen, setIsViewOpen] = useState(false)
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null)
  const [viewingSupplier, setViewingSupplier] = useState<Supplier | null>(null)
  const { getAllSuppliers, createSupplier, updateSupplier } = useSupplier()
  // Only the first load replaces the page: the context also reports saves as loading,
  // and unmounting then would close the supplier form and lose its input.
  const [loaded, setLoaded] = useState(false)
  const { toast } = useToast()
  const [showImportSupplierForm, setShowImportSupplierForm] = useState(false)

  const transformedSuppliers = useMemo(() => suppliers.map(transformSupplier), [suppliers])

  const normalizeSuppliers = (data: Supplier[]) => data.map(supplier => ({
    ...supplier,
    is_active: supplier.is_active === true || ["true", "1", 1].includes(supplier.is_active as unknown as string),
    created_at: supplier.created_at && !isNaN(new Date(supplier.created_at).getTime()) ? supplier.created_at : null,
  }))
  const loadSuppliers = useCallback(async () => {
    const data = await getAllSuppliers()
    setSuppliers(normalizeSuppliers(data))
  }, [getAllSuppliers])
  useEffect(() => {
    let active = true
    getAllSuppliers()
      .then(data => { if (active) setSuppliers(normalizeSuppliers(data)) })
      .finally(() => { if (active) setLoaded(true) })
    return () => { active = false }
  }, [getAllSuppliers])

  if (!loaded) return (
    <div className="ops-page">
      <p role="status" className="inline-flex items-center gap-2 py-16 text-muted-foreground">
        <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />{t("suppliers.loading")}
      </p>
    </div>
  )

  // ── Handlers ──────────────────────────────────────────────────────────────
  const handleCreateSupplier = () => { setEditingSupplier(null); setIsFormOpen(true) }
  const handleImportSupplier = () => setShowImportSupplierForm(true)
  const handleCloseImportForm = () => setShowImportSupplierForm(false)

  const handleEditSupplier = (supplier: Supplier) => {
    setEditingSupplier(supplier)
    setIsFormOpen(true)
  }

  const handleViewSupplier = (supplier: Supplier) => {
    setViewingSupplier(supplier)
    setIsViewOpen(true)
  }

  const handleFormSubmit = async (formData: SupplierFormData) => {
    // A failed save returns false (the context already showed the error): keep the form and its input.
    try {
      if (editingSupplier) {
        const response = await updateSupplier(editingSupplier.id, formData)
        if (response) {
          toast({ title: t("suppliers.toast.success"), description: t("suppliers.toast.updated") })
          await loadSuppliers()
        }
        if (!response) return
      } else {
        const response = await createSupplier(formData)
        if (response) {
          toast({ title: t("suppliers.toast.success"), description: t("suppliers.toast.created") })
          await loadSuppliers()
        }
        if (!response) return
      }
      setIsFormOpen(false)
      setEditingSupplier(null)
    } catch (error: unknown) {
      console.error('Erreur:', error)
      const errorMessage = error instanceof Error ? error.message : t("suppliers.toast.genericError")
      toast({
        variant: "destructive",
        title: t("suppliers.toast.error"),
        description: errorMessage,
      })
    }
  }

  return (
    <div className="ops-page">
      <OperationsHeading title={t("suppliers.title")} description={t("suppliers.description")} actions={<>
        <Button variant="outlined" onClick={handleImportSupplier}><Upload />{t("suppliers.import")}</Button>
        <Button onClick={handleCreateSupplier}><Plus />{t("suppliers.create")}</Button>
      </>} />

      <Tabs defaultValue="list" className="space-y-6">
        <TabsList aria-label={t("suppliers.tabs.label")} className="ops-tabs grid h-auto w-full grid-cols-3 gap-1 max-sm:[&>button]:text-xs [&>button]:whitespace-normal">
          <TabsTrigger value="list">{t("suppliers.tabs.list")}</TabsTrigger>
          <TabsTrigger value="analytics">{t("suppliers.tabs.analytics")}</TabsTrigger>
          <TabsTrigger value="performance">{t("suppliers.tabs.performance")}</TabsTrigger>
        </TabsList>

        <TabsContent value="list">
          <SupplierStats
            suppliers={suppliers}
            searchTerm={searchTerm}
            selectedSupplier={selectedSupplier}
            onSearchChange={setSearchTerm}
            onStatusChange={setSelectedSupplier}
            onViewSupplier={handleViewSupplier}
            onEditSupplier={handleEditSupplier}
          />
        </TabsContent>

        <TabsContent value="analytics">
          <SupplierAnalytics suppliers={transformedSuppliers} search={analyticsSearch} onSearch={setAnalyticsSearch} />
        </TabsContent>

        <TabsContent value="performance">
          <SupplierMetrics suppliers={transformedSuppliers} search={metricsSearch} onSearch={setMetricsSearch} />
        </TabsContent>
      </Tabs>

      <Dialog open={isFormOpen} onOpenChange={(open) => { setIsFormOpen(open); if (!open) setEditingSupplier(null) }}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingSupplier ? t("suppliers.form.editTitle") : t("suppliers.form.createTitle")}</DialogTitle>
            <DialogDescription>{t("suppliers.form.description")}</DialogDescription>
          </DialogHeader>
          <SupplierForm
            supplier={editingSupplier}
            onSubmit={handleFormSubmit}
            onCancel={() => { setIsFormOpen(false); setEditingSupplier(null) }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={isViewOpen} onOpenChange={setIsViewOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{viewingSupplier?.name ?? t("suppliers.detail.title")}</DialogTitle>
            <DialogDescription>{t("suppliers.detail.title")}</DialogDescription>
          </DialogHeader>
          {viewingSupplier && (
            <dl className="grid gap-4 sm:grid-cols-2">
              <Fact label={t("suppliers.detail.status")}>
                <span className="ops-pill" data-tone={viewingSupplier.is_active ? "success" : "neutral"}>
                  {viewingSupplier.is_active ? t("suppliers.status.active") : t("suppliers.status.inactive")}
                </span>
              </Fact>
              <Fact label={t("suppliers.detail.createdAt")}>{viewingSupplier.created_at ? formatDate(viewingSupplier.created_at) : "—"}</Fact>
              <Fact label={t("suppliers.detail.email")}>{viewingSupplier.email || "—"}</Fact>
              <Fact label={t("suppliers.detail.phone")}>{viewingSupplier.phone || "—"}</Fact>
              <Fact label={t("suppliers.detail.address")} wide>{viewingSupplier.address || "—"}</Fact>
              <Fact label={t("suppliers.detail.leadTime")}>{t("suppliers.days", { count: viewingSupplier.lead_time ?? 0 })}</Fact>
              <Fact label={t("suppliers.detail.minOrder")}>{(viewingSupplier.min_order_quantity ?? 0).toLocaleString()}</Fact>
              <Fact label={t("suppliers.detail.maxOrder")}>{(viewingSupplier.max_order_quantity ?? 0).toLocaleString()}</Fact>
              {viewingSupplier.products && viewingSupplier.products.length > 0 && (
                <Fact label={t("suppliers.detail.products")} wide>
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    {viewingSupplier.products.map((p) => (
                      <span key={p.id} className="ops-pill" data-tone="neutral">
                        {p.name} {p.unite_mesure ? `(${p.unite_mesure})` : ''}
                      </span>
                    ))}
                  </span>
                </Fact>
              )}
            </dl>
          )}
        </DialogContent>
      </Dialog>

      {showImportSupplierForm && (
        <ImportSupplierForm
          onClose={handleCloseImportForm}
          onImport={async () => {}}
          onSuccess={async () => {
            await loadSuppliers()
            setShowImportSupplierForm(false)
          }}
        />
      )}
    </div>
  )
}
