import { useEffect, useId, useState, type DragEvent, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { ArrowLeft, ArrowRight, Check, ImagePlus, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { NativeSelect } from "@/components/ui/native-select"
import { Switch } from "@/components/ui/switch"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { cn } from "@/lib/utils"
import { unites_mesures } from "@/types/unites_mesures"
import { categoryAPI, SupplierService } from "@/services/api"
import { useFormDraft } from "@/hooks/useFormDraft"
import { DraftNotice } from "@/components/DraftNotice"
import { isRecord } from "@/lib/draft-guards"

interface Category {
  id: number;
  name: string;
}

interface Supplier {
  id: number;
  name: string;
}

interface ProductImage {
  file: File;
  preview: string;
}

export interface ProductFormData {
  name: string;
  description: string;
  stock_threshold: number | string;
  category: number | string | null;
  price: number | string;
  currency: string;
  sku: string;
  current_stock: number | string;
  id?: number;
  supplier: number | string | null;
  est_perissable: boolean;
  unite_mesure: string;
  product_img: File | string | null;
  tags?: string[];
  threshold?: number | string;
}

interface ProductFormProps {
  onClose: () => void
  onSubmit: (data: FormData) => void
  initialData?: Partial<ProductFormData> & { tags?: string[]; threshold?: number | string }
  /** true : l'appelant fournit déjà le DialogContent ; sinon le formulaire ouvre son propre dialogue. */
  isDialog?: boolean
}

const MAX_IMAGES = 4

/** Champs texte du produit conservés en brouillon (les images, fichiers locaux, ne le sont pas). */
interface ProductDraft {
  name: string
  description: string
  stock_threshold: number | string
  category: number | string
  price: number | string
  sku: string
  current_stock: number | string
  supplier: number | string | null
  est_perissable: boolean
  unite_mesure: string
}

const isText = (value: unknown): value is number | string => typeof value === "string" || (typeof value === "number" && Number.isFinite(value))

function isProductDraft(value: unknown): value is ProductDraft {
  return isRecord(value)
    && typeof value.name === "string" && typeof value.description === "string" && typeof value.sku === "string"
    && isText(value.stock_threshold) && isText(value.category) && isText(value.price) && isText(value.current_stock)
    && (value.supplier === null || isText(value.supplier))
    && typeof value.est_perissable === "boolean" && typeof value.unite_mesure === "string"
}

function isBlankProduct(draft: ProductDraft): boolean {
  return !draft.name && !draft.description && !draft.stock_threshold && !draft.category && !draft.price && !draft.sku
    && !Number(draft.current_stock) && !draft.supplier && !draft.est_perissable && draft.unite_mesure === "pc"
}
const STEPS = ["info", "media", "pricing"] as const
type RequiredField = "name" | "stock_threshold" | "price" | "sku"
const FIELD_STEP: Record<RequiredField, number> = { name: 1, stock_threshold: 1, price: 3, sku: 3 }

function Field({ id, label, error, hint, children }: {
  id: string; label: ReactNode; error?: string; hint?: string; children: ReactNode
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p id={`${id}-error`} className="text-sm text-destructive">{error}</p>}
    </div>
  )
}

function describedBy(id: string, error?: string, hint?: boolean): string | undefined {
  if (error) return `${id}-error`
  return hint ? `${id}-hint` : undefined
}

export function ProductForm({ onClose, onSubmit, initialData, isDialog = false }: ProductFormProps) {
  const { t } = useTranslation()
  const uid = useId()
  const id = (name: string) => `${uid}-${name}`
  const [categories, setCategories] = useState<Category[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [images, setImages] = useState<ProductImage[]>([])
  const [uploadError, setUploadError] = useState("")
  const [dragging, setDragging] = useState(false)
  const [currentStep, setCurrentStep] = useState(1)
  const [errors, setErrors] = useState<Partial<Record<RequiredField, string>>>({})
  const [formData, setFormData] = useState({
    name: initialData?.name || "",
    description: initialData?.description || "",
    stock_threshold: initialData?.stock_threshold || initialData?.threshold || "",
    category: initialData?.category || "",
    price: initialData?.price || "",
    sku: initialData?.sku || "",
    current_stock: initialData?.current_stock || 0,
    id: initialData?.id || null,
    supplier: initialData?.supplier || null,
    est_perissable: initialData?.est_perissable || false,
    unite_mesure : initialData?.unite_mesure || "pc",
    product_img: initialData?.product_img || null,
  })
  const draftValue: ProductDraft = {
    name: formData.name, description: formData.description, stock_threshold: formData.stock_threshold,
    category: formData.category, price: formData.price, sku: formData.sku, current_stock: formData.current_stock,
    supplier: formData.supplier, est_perissable: formData.est_perissable, unite_mesure: formData.unite_mesure,
  }
  const draft = useFormDraft<ProductDraft>("produit", draftValue, {
    active: true,
    editing: Boolean(initialData),
    isEmpty: isBlankProduct,
    isValid: isProductDraft,
    restore: value => setFormData(prev => ({ ...prev, ...value })),
  })
  const cancel = () => { draft.clear(); onClose() }
  const resetDraft = () => {
    draft.clear()
    setFormData(prev => ({ ...prev, name: "", description: "", stock_threshold: "", category: "", price: "", sku: "", current_stock: 0, supplier: null, est_perissable: false, unite_mesure: "pc" }))
    setErrors({})
    setCurrentStep(1)
  }

  // Fetch categories and suppliers when component mounts
  useEffect(() => {
    const fetchData = async () => {
        try {
            // Fetch categories
            const catResponse = await categoryAPI.getCategories()
            if (catResponse && catResponse.data) {
                setCategories(catResponse.data.map(category => ({ ...category, id: Number(category.id) })));
            }

            // Fetch suppliers
            const supData = await SupplierService.getAllSuppliers()
            if (supData) {
                // Si supData est un tableau direct ou dans une propriété results/data
                const suppliersList = Array.isArray(supData) ? supData : (Array.isArray(supData.data) ? supData.data : supData.data ? [supData.data] : []);
                setSuppliers(suppliersList.map(supplier => ({ ...supplier, id: Number(supplier.id) })));
            }
        } catch (error) {
            console.error('Error fetching data:', error)
        }
    }

    fetchData()
  }, [])

  const handleInputChange = (field: string, value: string | boolean) => {
    setFormData(prev => ({ ...prev, [field]: value }))
    if (field in FIELD_STEP) setErrors(prev => ({ ...prev, [field]: undefined }))
  }

  /** Champs requis manquants, dans l'ordre d'affichage. */
  const missingFields = (only?: number): RequiredField[] => {
    const missing: RequiredField[] = []
    if (!formData.name) missing.push("name")
    if (!formData.stock_threshold) missing.push("stock_threshold")
    if (!formData.sku) missing.push("sku")
    if (!formData.price) missing.push("price")
    return only ? missing.filter(field => FIELD_STEP[field] === only) : missing
  }

  const errorText: Record<RequiredField, string> = {
    name: t("productForm.errors.nameRequired"),
    stock_threshold: t("productForm.errors.thresholdRequired"),
    price: t("productForm.errors.priceRequired"),
    sku: t("productForm.errors.skuRequired"),
  }

  const showErrors = (missing: RequiredField[]): boolean => {
    if (missing.length === 0) return false
    setErrors(Object.fromEntries(missing.map(field => [field, errorText[field]])))
    setCurrentStep(FIELD_STEP[missing[0]])
    // Le champ n'existe qu'une fois son étape rendue : focus au tour suivant.
    window.setTimeout(() => document.getElementById(id(missing[0]))?.focus(), 0)
    return true
  }

  const handleNext = () => {
    if (showErrors(missingFields(currentStep))) return
    if (currentStep < STEPS.length) setCurrentStep(currentStep + 1)
  }

  const handlePrev = () => {
    if (currentStep > 1) setCurrentStep(currentStep - 1)
  }

  // Bloque à 4 images dès la sélection : seuls les emplacements restants sont pris.
  const addFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return
    const imageFiles = Array.from(files).filter(file => file.type.startsWith("image/"))
    const remaining = MAX_IMAGES - images.length

    if (remaining <= 0) {
      setUploadError(t("productForm.imagesFull"))
      return
    }

    const filesToAdd = imageFiles.slice(0, remaining)
    setUploadError(imageFiles.length > remaining
      ? t("productForm.imagesPartial", { added: filesToAdd.length, total: imageFiles.length })
      : "")

    const newImages: ProductImage[] = filesToAdd.map(file => ({
      file,
      preview: URL.createObjectURL(file)
    }))
    setImages(prev => [...prev, ...newImages])
  }

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    addFiles(e.target.files)
    // Réinitialise l'input pour permettre de choisir à nouveau le même fichier.
    e.target.value = ""
  }

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault()
    setDragging(false)
    addFiles(event.dataTransfer.files)
  }

  const removeImage = (index: number) => {
    setImages(prev => {
      const newImages = [...prev]
      URL.revokeObjectURL(newImages[index].preview)
      newImages.splice(index, 1)
      return newImages
    })
    setUploadError("")
  }

  const handleSubmit = async () => {
    try {
      if (showErrors(missingFields())) return

      const formDataToSend = new FormData();

      const price           = parseFloat(formData.price.toString() || "0");
      const stock_threshold = parseInt(formData.stock_threshold.toString() || "10", 10);
      const current_stock   = parseInt(formData.current_stock.toString() || "0", 10);

      const productData: Record<string, unknown> = {
        name:           formData.name.trim(),
        description:    formData.description?.trim() || "",
        price,
        stock_threshold,
        current_stock,
        sku:            formData.sku.trim(),
        is_active:      true,
        category:       formData.category ? parseInt(formData.category.toString(), 10) : null,
        supplier:       formData.supplier ? parseInt(formData.supplier.toString(), 10) : null,
        est_perissable: Boolean(formData.est_perissable),
        unite_mesure:   formData.unite_mesure,
      };

      if (initialData?.id) {
        productData.id = initialData.id;
      }

      // Champs scalaires
      Object.entries(productData).forEach(([key, value]) => {
        if (value !== null && value !== undefined) {
          formDataToSend.append(key, value.toString());
        }
      });

      // Toutes les images téléversées, chacune sous la clé "product_img"
      // (productApi.ts les collecte via data.forEach et les envoie une à une).
      if (images.length > 0) {
        images.forEach((img) => {
          formDataToSend.append("product_img", img.file);
        });
      } else if (formData.product_img && typeof formData.product_img !== "string") {
        formDataToSend.append("product_img", formData.product_img as File);
      }

      draft.markSubmitted();
      onSubmit(formDataToSend);
    } catch (error) {
      console.error("Erreur lors de la préparation des données:", error);
    }
  };

  const optional = (label: string) => (
    <>{label} <span className="font-normal text-muted-foreground">({t("productForm.optional")})</span></>
  )
  const existingImage = typeof formData.product_img === "string" && formData.product_img ? formData.product_img : null
  const isLast = currentStep === STEPS.length

  const body = (
    <>
      <DialogHeader>
        <DialogTitle>{initialData ? t("productForm.editTitle") : t("productForm.createTitle")}</DialogTitle>
        <DialogDescription>{t("productForm.description")}</DialogDescription>
      </DialogHeader>

      <nav aria-label={t("productForm.stepsLabel")}>
        <ol className="grid grid-cols-3 gap-2">
          {STEPS.map((step, index) => {
            const number = index + 1
            const done = currentStep > number
            const current = currentStep === number
            return (
              <li key={step} aria-current={current ? "step" : undefined} className="min-w-0">
                <div className={cn(
                  "mb-2 h-1 rounded-full",
                  done || current ? "bg-(--md-primary)" : "bg-(--md-surface-container-high)",
                )} />
                <p className={cn("flex items-center gap-1.5 text-xs font-medium sm:text-sm", current ? "text-foreground" : "text-muted-foreground")}>
                  <span className={cn(
                    "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[0.7rem] font-semibold",
                    done || current ? "bg-(--md-primary) text-(--md-on-primary)" : "bg-(--md-surface-container-high) text-muted-foreground",
                  )}>
                    {done ? <Check aria-hidden="true" className="h-3 w-3" /> : number}
                  </span>
                  <span className="truncate">{t(`productForm.steps.${step}`)}</span>
                </p>
              </li>
            )
          })}
        </ol>
        <p className="sr-only" aria-live="polite">{t("productForm.stepOf", { current: currentStep, total: STEPS.length })}</p>
      </nav>

      <form
        noValidate
        className="space-y-6"
        onSubmit={event => { event.preventDefault(); if (isLast) void handleSubmit(); else handleNext() }}
      >
        <DraftNotice restoredAt={draft.restoredAt} onDiscard={resetDraft} />
        {currentStep === 1 && (
          <fieldset className="space-y-4">
            <legend className="sr-only">{t("productForm.steps.info")}</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id={id("name")} label={t("productForm.name")} error={errors.name}>
                <Input
                  id={id("name")}
                  value={formData.name}
                  placeholder={t("productForm.namePlaceholder")}
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={describedBy(id("name"), errors.name)}
                  onChange={(e) => handleInputChange("name", e.target.value)}
                />
              </Field>
              <Field id={id("stock_threshold")} label={t("productForm.threshold")} error={errors.stock_threshold} hint={t("productForm.thresholdHint")}>
                <Input
                  id={id("stock_threshold")}
                  type="number"
                  min="0"
                  inputMode="numeric"
                  value={formData.stock_threshold}
                  aria-invalid={Boolean(errors.stock_threshold)}
                  aria-describedby={describedBy(id("stock_threshold"), errors.stock_threshold, true)}
                  onChange={(e) => handleInputChange("stock_threshold", e.target.value)}
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field id={id("category")} label={t("productForm.category")}>
                <NativeSelect
                  id={id("category")}
                  value={formData.category?.toString() || ""}
                  onChange={(e) => handleInputChange("category", e.target.value)}
                >
                  <option value="">{t("productForm.categoryNone")}</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id.toString()}>{category.name}</option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id={id("supplier")} label={t("productForm.supplier")}>
                <NativeSelect
                  id={id("supplier")}
                  value={formData.supplier?.toString() || ""}
                  onChange={(e) => handleInputChange("supplier", e.target.value)}
                >
                  <option value="">{t("productForm.supplierNone")}</option>
                  {suppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id.toString()}>{supplier.name}</option>
                  ))}
                </NativeSelect>
              </Field>
            </div>

            <Field id={id("description")} label={optional(t("productForm.description_label"))}>
              <Textarea
                id={id("description")}
                rows={3}
                value={formData.description}
                onChange={(e) => handleInputChange("description", e.target.value)}
                placeholder={t("productForm.descriptionPlaceholder")}
              />
            </Field>

            <div className="flex items-center gap-3">
              <Switch
                id={id("est_perissable")}
                checked={formData.est_perissable}
                onCheckedChange={(checked) => handleInputChange("est_perissable", checked)}
              />
              <Label htmlFor={id("est_perissable")}>{t("productForm.perishable")}</Label>
            </div>
          </fieldset>
        )}

        {currentStep === 2 && (
          <fieldset className="space-y-4">
            <legend className="text-sm font-medium">{t("productForm.images")}</legend>
            {existingImage && images.length === 0 && (
              <figure className="flex items-center gap-3 text-sm text-muted-foreground">
                <img src={existingImage} alt="" className="h-16 w-16 rounded-lg object-cover" />
                <figcaption>{t("productForm.currentImage")}</figcaption>
              </figure>
            )}
            <label
              htmlFor={id("images")}
              onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-8 text-center transition-colors",
                "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
                dragging ? "border-(--md-primary) bg-(--md-primary-container)" : "border-border hover:bg-(--md-surface-container-low)",
                images.length >= MAX_IMAGES && "cursor-not-allowed opacity-60",
              )}
            >
              <ImagePlus aria-hidden="true" className="h-8 w-8 text-muted-foreground" />
              <span className="text-sm font-medium">{t("productForm.dropzone")}</span>
              <span id={`${id("images")}-hint`} className="text-xs text-muted-foreground">
                {t("productForm.imagesHint")} {t("productForm.dropzoneCount", { count: images.length })}
              </span>
              <input
                id={id("images")}
                type="file"
                name="product_img"
                multiple
                accept="image/*"
                className="sr-only"
                disabled={images.length >= MAX_IMAGES}
                aria-describedby={`${id("images")}-hint${uploadError ? ` ${id("images")}-error` : ""}`}
                onChange={handleImageUpload}
              />
            </label>
            {uploadError && <p id={`${id("images")}-error`} role="alert" className="text-sm text-destructive">{uploadError}</p>}

            {images.length > 0 && (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {images.map((image, index) => (
                  <li key={image.preview} className="relative">
                    <img
                      src={image.preview}
                      alt={t("productForm.imageAlt", { index: index + 1 })}
                      className="h-28 w-full rounded-lg object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removeImage(index)}
                      aria-label={t("productForm.removeImage", { index: index + 1 })}
                      className="absolute right-1.5 top-1.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-(--md-surface-container-lowest)/90 text-foreground shadow-sm hover:bg-(--md-error-container) hover:text-(--md-on-error-container) focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <X aria-hidden="true" className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
        )}

        {currentStep === 3 && (
          <fieldset className="space-y-4">
            <legend className="sr-only">{t("productForm.steps.pricing")}</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id={id("sku")} label={t("productForm.sku")} error={errors.sku}>
                <Input
                  id={id("sku")}
                  value={formData.sku}
                  placeholder={t("productForm.skuPlaceholder")}
                  aria-invalid={Boolean(errors.sku)}
                  aria-describedby={describedBy(id("sku"), errors.sku)}
                  onChange={(e) => handleInputChange("sku", e.target.value)}
                />
              </Field>
              <Field id={id("unite_mesure")} label={t("productForm.unit")}>
                <NativeSelect
                  id={id("unite_mesure")}
                  name="unite_mesure"
                  value={formData.unite_mesure}
                  onChange={(e) => handleInputChange("unite_mesure", e.target.value)}
                >
                  {unites_mesures.map((unite) => (
                    <option key={unite.symbol} value={unite.symbol}>{t(`units.${unite.symbol}`, { defaultValue: unite.name })} ({unite.symbol})</option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id={id("price")} label={t("productForm.price")} error={errors.price}>
                <div className="relative">
                  <Input
                    id={id("price")}
                    type="number"
                    min="0"
                    inputMode="decimal"
                    className="pr-10"
                    value={formData.price}
                    placeholder={t("productForm.pricePlaceholder")}
                    aria-invalid={Boolean(errors.price)}
                    aria-describedby={describedBy(id("price"), errors.price)}
                    onChange={(e) => handleInputChange("price", e.target.value)}
                  />
                  <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                    {t("productForm.currency")}
                  </span>
                </div>
              </Field>
              <Field id={id("current_stock")} label={t("productForm.initialStock")}>
                <Input
                  id={id("current_stock")}
                  type="number"
                  min="0"
                  inputMode="numeric"
                  value={formData.current_stock}
                  placeholder={t("productForm.initialStockPlaceholder")}
                  onChange={(e) => handleInputChange("current_stock", e.target.value)}
                />
              </Field>
            </div>
          </fieldset>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="outlined" onClick={currentStep === 1 ? cancel : handlePrev}>
            {currentStep === 1
              ? t("productForm.cancel")
              : <><ArrowLeft aria-hidden="true" className="mr-2 h-4 w-4" />{t("productForm.previous")}</>}
          </Button>
          <Button type="submit">
            {isLast
              ? t("productForm.submit")
              : <>{t("productForm.next")}<ArrowRight aria-hidden="true" className="ml-2 h-4 w-4" /></>}
          </Button>
        </DialogFooter>
      </form>
    </>
  )

  if (isDialog) return body

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        {body}
      </DialogContent>
    </Dialog>
  )
}
