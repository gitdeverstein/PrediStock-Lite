import { isAxiosError } from "axios";
import { useEffect, useId, useState, useCallback } from "react"
import { Link, useParams, useNavigate } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { useQuery } from "@tanstack/react-query"
import { Banknote, Boxes, ChevronDown, ChevronLeft, ChevronRight, ImageOff, LoaderCircle, Maximize2, Package, Package2, Pencil, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { ProductForm } from "@/components/ProductForm"
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal"
import { OperationsHeading, OperationsMetric } from "@/components/operations/OperationsUI"
import { formatAmount } from "@/components/achat-vente/format"
import { useProducts } from "@/hooks/useProducts"
import API from '@/lib/api-client'
import { categoryAPI } from '@/services/api'
import { PDVData } from '@/types/types'
import { saveProduct } from "@/components/productApi"
import { toast } from '@/components/ui/use-toast'

// ── Types ─────────────────────────────────────────────────────────────────────
type Product = {
  id: number
  name: string
  category: number | null
  price: string | number
  current_stock: number
  stock_threshold: number
  product_img: string
  description: string
  sku?: string
  supplier?: number | null
  est_perissable?: boolean
  unite_mesure?: string
  extra_images?: string[]
  unassigned_stock?: number
}

interface PDV {
  id: number
  designation: string
  quantite: number
  nombre: number
}

const TH = "h-10 px-3 text-left align-middle text-xs font-medium text-muted-foreground"
const TD = "px-3 py-3 align-middle"

// ── Statut stock ──────────────────────────────────────────────────────────────
export function getStockStatus(
  current_stock: number,
  stock_threshold: number
): "rupture" | "critique" | "stock_faible" | "en_stock" {
  if (current_stock === 0) return "rupture"
  if (stock_threshold <= 0) return "en_stock"
  const ratio = current_stock / stock_threshold
  if (ratio <= 0.25) return "critique"
  if (ratio <= 0.50) return "stock_faible"
  return "en_stock"
}

const STATUS_TONE = { rupture: "danger", critique: "danger", stock_faible: "warning", en_stock: "success" } as const

function StockStatusPill({ stock, threshold }: { stock: number; threshold: number }) {
  const { t } = useTranslation()
  const status = getStockStatus(stock, threshold)
  return <span className="ops-pill" data-tone={STATUS_TONE[status]}>{t(`products.status.${status}`)}</span>
}

// ── Galerie ───────────────────────────────────────────────────────────────────
function ImageGallery({ images, productName }: { images: string[]; productName: string }) {
  const { t } = useTranslation()
  const [current, setCurrent] = useState(0)
  const [zoomed, setZoomed] = useState(false)
  const [from, setFrom] = useState<"left" | "right" | undefined>(undefined)

  const goTo = (index: number) => {
    if (index === current) return
    setFrom(index > current ? "right" : "left")
    setCurrent(index)
  }
  const prev = () => { setFrom("left"); setCurrent((current - 1 + images.length) % images.length) }
  const next = () => { setFrom("right"); setCurrent((current + 1) % images.length) }

  if (images.length === 0) {
    return (
      <div className="flex aspect-square flex-col items-center justify-center gap-3 rounded-(--md-radius-lg) bg-(--md-surface-container-low) text-muted-foreground">
        <ImageOff className="h-12 w-12" aria-hidden="true" />
        <span className="text-sm">{t("productDetails.gallery.empty")}</span>
      </div>
    )
  }

  const counter = t("productDetails.gallery.counter", { index: current + 1, total: images.length })
  const arrow = "absolute top-1/2 -translate-y-1/2 rounded-full bg-(--md-surface-container-lowest)/90 shadow-(--md-shadow-soft) hover:bg-(--md-surface-container-lowest)"

  return (
    <section className="space-y-3" aria-label={t("productDetails.gallery.label")}>
      <div className="relative aspect-square overflow-hidden rounded-(--md-radius-lg) bg-(--md-surface-container-low)">
        <button type="button" onClick={() => setZoomed(true)} aria-label={t("productDetails.gallery.zoom")}
          className="block h-full w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          <img key={current} src={images[current]} data-from={from}
            alt={t("productDetails.gallery.image", { name: productName, index: current + 1, total: images.length })}
            className="ops-gallery-image h-full w-full object-cover" />
        </button>
        <Maximize2 className="pointer-events-none absolute right-3 top-3 h-8 w-8 rounded-full bg-(--md-surface-container-lowest)/90 p-2 text-foreground" aria-hidden="true" />
        {images.length > 1 && <>
          <Button type="button" variant="text" size="icon" className={`${arrow} left-3`} onClick={prev} aria-label={t("productDetails.gallery.previous")}><ChevronLeft /></Button>
          <Button type="button" variant="text" size="icon" className={`${arrow} right-3`} onClick={next} aria-label={t("productDetails.gallery.next")}><ChevronRight /></Button>
          <span className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-(--md-surface-container-lowest)/90 px-2.5 py-0.5 text-xs font-medium tabular-nums">{counter}</span>
        </>}
      </div>

      {images.length > 1 && (
        <div className="grid grid-cols-4 gap-2">
          {images.map((img, index) => (
            <button key={img} type="button" onClick={() => goTo(index)}
              aria-label={t("productDetails.gallery.goTo", { index: index + 1 })} aria-current={current === index ? "true" : undefined}
              className={`aspect-square overflow-hidden rounded-(--md-radius-md) border-2 transition-[border-color,opacity] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                current === index ? "border-(--md-primary)" : "border-transparent opacity-70 hover:opacity-100"}`}>
              <img src={img} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}

      <Dialog open={zoomed} onOpenChange={setZoomed}>
        <DialogContent className="max-w-[min(96vw,1100px)] p-3"
          onKeyDown={e => { if (images.length > 1 && e.key === "ArrowLeft") prev(); if (images.length > 1 && e.key === "ArrowRight") next() }}>
          <DialogTitle className="sr-only">{t("productDetails.gallery.zoomTitle", { name: productName })}</DialogTitle>
          <div className="relative flex items-center justify-center">
            <img key={current} src={images[current]} data-from={from}
              alt={t("productDetails.gallery.image", { name: productName, index: current + 1, total: images.length })}
              className="ops-gallery-image max-h-[80vh] max-w-full rounded-(--md-radius-md) object-contain" />
            {images.length > 1 && <>
              <Button type="button" variant="text" size="icon" className={`${arrow} left-2`} onClick={prev} aria-label={t("productDetails.gallery.previous")}><ChevronLeft /></Button>
              <Button type="button" variant="text" size="icon" className={`${arrow} right-2`} onClick={next} aria-label={t("productDetails.gallery.next")}><ChevronRight /></Button>
            </>}
          </div>
          {images.length > 1 && <p className="text-center text-sm tabular-nums text-muted-foreground" aria-live="polite">{counter}</p>}
        </DialogContent>
      </Dialog>
    </section>
  )
}

/** Section repliable : un vrai bouton porte l’état ouvert/fermé. */
function CollapsibleSection({ title, summary, open, onToggle, icon, children }: {
  title: string; summary: string; open: boolean; onToggle: () => void; icon: React.ReactNode; children: React.ReactNode
}) {
  const panelId = useId()
  return (
    <section className="ops-surface">
      <h2>
        <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={panelId}
          className="flex w-full items-center gap-3 rounded-(--md-radius-lg) p-4 text-left hover:bg-(--md-surface-container-low) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:p-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-(--md-radius-md) bg-(--md-primary-container) text-(--md-on-primary-container) [&_svg]:h-5 [&_svg]:w-5" aria-hidden="true">{icon}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-title font-semibold">{title}</span>
            <span className="block text-sm font-normal text-muted-foreground">{summary}</span>
          </span>
          <ChevronDown className={`h-5 w-5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
      </h2>
      {open && <div id={panelId} className="border-t">{children}</div>}
    </section>
  )
}

// ── Composant principal ───────────────────────────────────────────────────────
/** Une instance par produit : changer d’identifiant repart d’un état propre. */
export default function ProductDetails() {
  const { id } = useParams<{ id: string }>()
  return <ProductDetailsView key={id} />
}

function ProductDetailsView() {
  const { t } = useTranslation()
  const formId = useId()
  const navigate = useNavigate()
  const { products, loading, refetch } = useProducts()

  // ✅ State local pour le produit chargé directement par ID (évite le pb de pagination)
  const [currentProduct, setCurrentProduct] = useState<Product | null>(null)

  const [allImages, setAllImages] = useState<string[]>([])
  const [showOtherProducts, setShowOtherProducts] = useState(false)
  const [showPDVList, setShowPDVList] = useState(true)
  const [showProductForm, setShowProductForm] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [productToDelete, setProductToDelete] = useState<Product | null>(null)
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [listePDV, setListePDV] = useState<PDV[]>([])
  const [designation, setDesignation] = useState("")
  const [stockInitial, setStockInitial] = useState<number>(0)

  const { id } = useParams<{ id: string }>()

  const { data: categories = {} } = useQuery({
    queryKey: ["categories-map"],
    queryFn: async () => {
      const response = await categoryAPI.getCategories()
      return Object.fromEntries((response?.data ?? []).filter(c => c.id).map(c => [c.id, c.name])) as Record<number, string>
    },
  })

  // ✅ Priorité au produit chargé directement, fallback sur la liste paginée
  const productRaw = currentProduct ?? (products.find((p) => String(p.id) === id) as Product | undefined)
  const otherProducts = products.filter((p) => String(p.id) !== id) as Product[]

  // ── Charger le produit + ses images directement par ID ────────────────────
  const fetchProductImages = useCallback(async () => {
    try {
      if (!id) return
      const response = await API.get(`catalogue/products/${id}/`)
      const data: Product = response.data || response.data

      // ✅ Stocker le produit complet (résout le pb de pagination)
      setCurrentProduct(data)

      const imgs: string[] = []
      if (data.product_img) imgs.push(data.product_img)
      if (Array.isArray(data.extra_images)) {
        data.extra_images.forEach((url: string) => {
          if (url && !imgs.includes(url)) imgs.push(url)
        })
      }
      setAllImages(imgs)
    } catch (e) {
      console.error("Erreur chargement images:", e)
    }
  }, [id])

  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    API.get(`catalogue/products/${id}/`, { signal: controller.signal }).then(({ data }: { data: Product }) => {
      setCurrentProduct(data)
      setAllImages([...new Set([data.product_img, ...(data.extra_images || [])].filter((url): url is string => !!url))])
    }).catch(error => { if (!controller.signal.aborted) console.error("Erreur chargement images:", error) })
    return () => controller.abort()
  }, [id])

  // ── PDV ───────────────────────────────────────────────────────────────────
  const fetch_liste_PDV = useCallback(async () => {
    try {
      if (!id) return
      const response = await API.get(`catalogue/produits-dv/par_produit/?product=${id}`)
      setListePDV(response.data)
    } catch (error) {
      console.error("Erreur PDV:", error)
    }
  }, [id])

  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    API.get(`catalogue/produits-dv/par_produit/?product=${id}`, { signal: controller.signal }).then(({ data }) => setListePDV(data)).catch(error => { if (!controller.signal.aborted) console.error("Erreur PDV:", error) })
    return () => controller.abort()
  }, [id])

  const setPDV = async () => {
    const pdvData: PDVData & { stock_initial?: number } = {
      designation,
      product: parseInt(id || "0"),
      stock_initial: stockInitial
    }
    try {
      const response = await API.post('catalogue/produits-dv/', pdvData)
      toast({ title: t("productDetails.toast.success"), description: (response.data.message || t("productDetails.toast.variantCreated")) as string })
      setDesignation(""); setStockInitial(0); fetch_liste_PDV(); fetchProductImages()
    } catch (error: unknown) {
      const msg = (isAxiosError(error) ? error.response?.data?.message : undefined) || t("productDetails.toast.variantFailed")
      toast({ title: t("productDetails.toast.error"), description: msg, variant: "destructive" })
    }
  }

  const handleEditProduct   = (p: Product) => { setEditingProduct(p); setShowProductForm(true) }
  const handleDeleteClick   = (p: Product) => { setProductToDelete(p); setShowDeleteModal(true) }

  // ✅ Suppression : appel API DELETE + redirection
  const handleConfirmDelete = async () => {
    if (!productToDelete) return
    try {
      await API.delete(`catalogue/products/${productToDelete.id}/`)
      toast({ title: t("productDetails.toast.success"), description: t("productDetails.toast.deleted") })
      setShowDeleteModal(false)
      setProductToDelete(null)
      navigate('/products')
    } catch (error) {
      console.error("Erreur suppression:", error)
      toast({
        title: t("productDetails.toast.error"),
        description: t("productDetails.toast.deleteFailed"),
        variant: "destructive"
      })
    }
  }

  const handleCloseForm = () => {
    setShowProductForm(false); setEditingProduct(null); refetch()
  }

  const handleSubmitProduct = async (data: FormData) => {
    try {
      await saveProduct(data)
      setShowProductForm(false); setEditingProduct(null)
    } catch (error) {
      console.error("Erreur sauvegarde:", error)
      toast({ title: t("productDetails.toast.error"), description: t("productDetails.toast.saveFailed"), variant: "destructive" })
    } finally {
      refetch(); fetchProductImages()
    }
  }

  const categoryLabel = (category: number | null) =>
    category ? (categories[category] ?? t("productDetails.unknownCategory")) : t("productDetails.uncategorized")

  // ── Rendu ─────────────────────────────────────────────────────────────────
  // Pendant le chargement initial (pas encore de produit local ni dans la liste)
  if (!productRaw && loading) return (
    <div className="ops-page">
      <p role="status" className="inline-flex items-center gap-2 py-16 text-muted-foreground">
        <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />{t("productDetails.loading")}
      </p>
    </div>
  )
  if (!productRaw) return (
    <div className="ops-page">
      <div role="alert" className="ops-surface flex flex-col items-start gap-3 p-6">
        <p className="text-title font-semibold">{t("productDetails.notFound")}</p>
        <Button asChild variant="outlined"><Link to="/products"><ChevronLeft />{t("productDetails.backToList")}</Link></Button>
      </div>
    </div>
  )

  const product: Product = productRaw
  const unit = product.unite_mesure ?? ""

  return (
    <div className="ops-page">
      <nav aria-label={t("productDetails.breadcrumb")}>
        <ol className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
          <li><Link to="/products" className="rounded-sm hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{t("productDetails.products")}</Link></li>
          <li aria-hidden="true"><ChevronRight className="h-3.5 w-3.5" /></li>
          <li aria-current="page" className="truncate font-medium text-foreground">{product.name}</li>
        </ol>
      </nav>

      <OperationsHeading title={product.name} description={product.description || t("productDetails.noDescription")} actions={<>
        <Button variant="outlined" className="text-(--md-error)" onClick={() => handleDeleteClick(product)}><Trash2 />{t("productDetails.remove")}</Button>
        <Button onClick={() => handleEditProduct(product)}><Pencil />{t("productDetails.edit")}</Button>
      </>} />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="ops-surface p-4">
          <ImageGallery images={allImages} productName={product.name} />
        </div>

        <div className="space-y-6">
          <dl className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <div className="flex items-center gap-2"><dt className="text-muted-foreground">{t("productDetails.status")}</dt>
              <dd><StockStatusPill stock={product.current_stock} threshold={product.stock_threshold} /></dd></div>
            <div className="flex items-center gap-2"><dt className="sr-only">{t("productDetails.others.columns.category")}</dt>
              <dd><span className="ops-pill" data-tone="neutral">{categoryLabel(product.category)}</span></dd></div>
            <div className="flex items-center gap-2"><dt className="text-muted-foreground">{t("productDetails.reference")}</dt>
              <dd className="font-mono">{product.sku || `#${product.id}`}</dd></div>
          </dl>

          <div className="ops-grid">
            <OperationsMetric label={t("productDetails.price")} value={formatAmount(product.price)} icon={<Banknote />} />
            <OperationsMetric label={t("productDetails.stock")} value={`${product.current_stock} ${unit}`.trim()} icon={<Package2 />} />
            <OperationsMetric label={t("productDetails.unassigned")} value={product.unassigned_stock != null ? `${product.unassigned_stock} ${unit}`.trim() : "—"} icon={<Boxes />} />
          </div>

          <section className="ops-surface p-5" aria-labelledby={`${formId}-variant`}>
            <h2 id={`${formId}-variant`} className="text-title font-semibold">{t("productDetails.variant.title")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("productDetails.variant.description")}</p>
            <form className="mt-4 grid gap-4 sm:grid-cols-2" noValidate onSubmit={e => { e.preventDefault(); void setPDV() }}>
              <div className="space-y-2">
                <Label htmlFor={`${formId}-designation`}>{t("productDetails.variant.designation")}</Label>
                <Input id={`${formId}-designation`} value={designation} onChange={(e) => setDesignation(e.target.value)}
                  placeholder={t("productDetails.variant.designationPlaceholder")} />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${formId}-stock`}>{t("productDetails.variant.stock", { unit })}</Label>
                <Input id={`${formId}-stock`} type="number" min={0} inputMode="decimal" value={stockInitial}
                  onChange={(e) => setStockInitial(parseFloat(e.target.value) || 0)} aria-describedby={`${formId}-available`} />
                <p id={`${formId}-available`} className="text-xs text-muted-foreground">
                  {t("productDetails.variant.available", { value: product.unassigned_stock ?? "—", unit })}
                </p>
              </div>
              <div className="sm:col-span-2 sm:flex sm:justify-end">
                <Button type="submit" variant="tonal" className="w-full sm:w-auto"><Package2 />{t("productDetails.variant.submit")}</Button>
              </div>
            </form>
          </section>
        </div>
      </div>

      <CollapsibleSection title={t("productDetails.variants.title")} summary={t("productDetails.variants.count", { count: listePDV.length })}
        open={showPDVList} onToggle={() => setShowPDVList(!showPDVList)} icon={<Package2 />}>
        {listePDV.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted-foreground">{t("productDetails.variants.empty")}</p>
        ) : (
          <div className="ops-ledger-scroller" tabIndex={0} role="region" aria-label={t("productDetails.variants.table")}>
            <table className="w-full min-w-0! text-sm">
              <thead className="border-b bg-(--md-surface-container-low)">
                <tr>
                  <th scope="col" className={TH}>{t("productDetails.variants.designation")}</th>
                  <th scope="col" className={`${TH} text-right`}>{t("productDetails.variants.stock", { unit })}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {listePDV.map((pdv) => (
                  <tr key={pdv.id}>
                    <td className={`${TD} font-medium`}>{pdv.designation}</td>
                    <td className={`${TD} text-right font-semibold tabular-nums`}>{pdv.nombre} {unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CollapsibleSection>

      <CollapsibleSection title={t("productDetails.others.title")} summary={t("productDetails.others.count", { count: otherProducts.length })}
        open={showOtherProducts} onToggle={() => setShowOtherProducts(!showOtherProducts)} icon={<Package />}>
        <div className="ops-ledger-scroller" tabIndex={0} role="region" aria-label={t("productDetails.others.table")}>
          <table className="w-full text-sm">
            <thead className="border-b bg-(--md-surface-container-low)">
              <tr>
                <th scope="col" className={TH}>{t("productDetails.others.columns.product")}</th>
                <th scope="col" className={TH}>{t("productDetails.others.columns.category")}</th>
                <th scope="col" className={`${TH} text-right`}>{t("productDetails.others.columns.price")}</th>
                <th scope="col" className={`${TH} text-right`}>{t("productDetails.others.columns.stock")}</th>
                <th scope="col" className={TH}>{t("productDetails.others.columns.status")}</th>
                <th scope="col" className={`${TH} text-right`}>{t("productDetails.others.columns.value")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {otherProducts.map((p) => (
                <tr key={p.id} className="hover:bg-(--md-surface-container-low)">
                  <td className={TD}>
                    <div className="flex items-center gap-3">
                      {p.product_img
                        ? <img src={p.product_img} alt="" className="h-10 w-10 shrink-0 rounded-(--md-radius-sm) border object-cover" />
                        : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-(--md-radius-sm) bg-(--md-surface-container)"><Package className="h-4 w-4 text-muted-foreground" aria-hidden="true" /></span>}
                      <Link to={`/product/${p.id}`} className="font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{p.name}</Link>
                    </div>
                  </td>
                  <td className={TD}><span className="ops-pill" data-tone="neutral">{categoryLabel(p.category)}</span></td>
                  <td className={`${TD} whitespace-nowrap text-right tabular-nums`}>{formatAmount(p.price)}</td>
                  <td className={`${TD} text-right tabular-nums`}>{p.current_stock}</td>
                  <td className={TD}><StockStatusPill stock={p.current_stock} threshold={p.stock_threshold} /></td>
                  <td className={`${TD} whitespace-nowrap text-right font-semibold tabular-nums`}>{formatAmount(p.current_stock * Number(p.price))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>

      {showProductForm && editingProduct && (
        <ProductForm onClose={handleCloseForm} onSubmit={handleSubmitProduct} initialData={editingProduct} />
      )}
      {showDeleteModal && productToDelete && (
        <DeleteConfirmationModal
          isOpen={showDeleteModal}
          onClose={() => setShowDeleteModal(false)}
          onConfirm={handleConfirmDelete}
          productName={productToDelete.name}
        />
      )}
    </div>
  )
}
