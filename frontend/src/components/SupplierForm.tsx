import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { useToast } from "@/hooks/use-toast"
import { useSupplier } from "@/hooks/useSupplier"
import { Supplier, SupplierFormData } from "@/types/types"
import { fetchAllPages } from '@/lib/pagination'
import { useFormDraft } from "@/hooks/useFormDraft"
import { DraftNotice } from "@/components/DraftNotice"
import { isArrayOf, isNumber, isRecord } from "@/lib/draft-guards"

interface SupplierFormProps {
  supplier?: Supplier | null;
  onSubmit: (data: SupplierFormData) => void;
  onCancel: () => void;
}

interface ProductOption {
  id: number
  name: string
  sku: string
  unite_mesure: string
}

type ErrorField = "name" | "email" | "phone" | "maxOrder"

const EMPTY_SUPPLIER = {
  name: "", email: "", phone: "", address: "", leadTime: 7, minOrderQuantity: 1, maxOrderQuantity: 1000, isActive: true,
}
interface SupplierDraft { form: typeof EMPTY_SUPPLIER; products: ProductOption[] }

function isProductOption(value: unknown): value is ProductOption {
  return isRecord(value) && isNumber(value.id) && typeof value.name === "string"
    && typeof value.sku === "string" && typeof value.unite_mesure === "string"
}

function isSupplierDraft(value: unknown): value is SupplierDraft {
  if (!isRecord(value) || !isRecord(value.form) || !isArrayOf(value.products, isProductOption)) return false
  const form = value.form
  return typeof form.name === "string" && typeof form.email === "string" && typeof form.phone === "string"
    && typeof form.address === "string" && isNumber(form.leadTime) && isNumber(form.minOrderQuantity)
    && isNumber(form.maxOrderQuantity) && typeof form.isActive === "boolean"
}

function isBlankSupplier({ form, products }: SupplierDraft): boolean {
  return products.length === 0 && (Object.keys(EMPTY_SUPPLIER) as (keyof typeof EMPTY_SUPPLIER)[])
    .every(field => form[field] === EMPTY_SUPPLIER[field])
}
type FormErrors = Partial<Record<ErrorField, string>>

const PHONE_PATTERN = /^\+261\s(32|33|34|37|38|39)\s\d{2}\s\d{3}\s\d{2}$/

function validatePhoneNumber(phone: string): boolean {
  return PHONE_PATTERN.test(phone)
}

function formatPhoneNumber(value: string): string {
  if (!value || value === '+') return ''
  let cleaned = value.replace(/[^\d+]/g, '')
  if (cleaned.length <= 4) cleaned = '+261'
  if (!cleaned.startsWith('+261')) {
    if (cleaned.startsWith('0')) cleaned = '+261' + cleaned.slice(1)
    else if (!cleaned.startsWith('+')) cleaned = '+261' + cleaned
  }
  if (cleaned.length >= 4) cleaned = cleaned.slice(0, 4) + ' ' + cleaned.slice(4)
  if (cleaned.length >= 7) cleaned = cleaned.slice(0, 7) + ' ' + cleaned.slice(7)
  if (cleaned.length >= 10) cleaned = cleaned.slice(0, 10) + ' ' + cleaned.slice(10)
  if (cleaned.length >= 14) cleaned = cleaned.slice(0, 14) + ' ' + cleaned.slice(14)
  if (cleaned.length < 4) return '+261'
  return cleaned
}

function Field({ id, label, error, hint, children }: {
  id: string; label: string; error?: string; hint?: string; children: ReactNode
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

/** aria-describedby du champ : l'erreur remplace l'aide quand elle existe. */
function describedBy(id: string, error?: string, hint?: boolean): string | undefined {
  if (error) return `${id}-error`
  return hint ? `${id}-hint` : undefined
}

export function SupplierForm(props: SupplierFormProps) {
  return <SupplierFormFields key={props.supplier?.id ?? "new"} {...props} />
}

function SupplierFormFields({ supplier, onSubmit, onCancel }: SupplierFormProps) {
  const { t } = useTranslation()
  const { isLoading } = useSupplier()
  const { toast } = useToast()
  const uid = useId()
  const ids = {
    name: `${uid}-name`, email: `${uid}-email`, phone: `${uid}-phone`, leadTime: `${uid}-lead`,
    address: `${uid}-address`, minOrder: `${uid}-min`, maxOrder: `${uid}-max`, active: `${uid}-active`,
    products: `${uid}-products`, listbox: `${uid}-products-list`,
  }
  const fieldRefs = useRef<Partial<Record<ErrorField, HTMLInputElement | null>>>({})
  const [errors, setErrors] = useState<FormErrors>({})
  const productQuery = useQuery({
    queryKey: ['supplier-form-products'],
    queryFn: ({ signal }) => fetchAllPages<ProductOption>('catalogue/products/?page_size=100', signal),
  })
  const allProducts = productQuery.data ?? []
  const [productSearch, setProductSearch] = useState("")
  const [selectedProducts, setSelectedProducts] = useState<ProductOption[]>(() => supplier?.products ?? [])
  const [showProductDropdown, setShowProductDropdown] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)

  const [formData, setFormData] = useState(() => ({
    name: supplier?.name ?? "",
    email: supplier?.email ?? "",
    phone: supplier?.phone ?? "",
    address: supplier?.address ?? "",
    leadTime: supplier?.lead_time ?? 7,
    minOrderQuantity: supplier?.min_order_quantity ?? 1,
    maxOrderQuantity: supplier?.max_order_quantity ?? 1000,
    isActive: supplier ? Boolean(supplier.is_active) : true,
  }))

  const draft = useFormDraft<SupplierDraft>("fournisseur", { form: formData, products: selectedProducts }, {
    active: true,
    editing: Boolean(supplier),
    isEmpty: isBlankSupplier,
    isValid: isSupplierDraft,
    restore: value => { setFormData(value.form); setSelectedProducts(value.products) },
  })
  const cancel = () => { draft.clear(); onCancel() }
  const resetDraft = () => { draft.clear(); setFormData(EMPTY_SUPPLIER); setSelectedProducts([]); setErrors({}) }

  const validateForm = (): boolean => {
    const next: FormErrors = {}
    if (!formData.name.trim()) next.name = t("supplierForm.errors.nameRequired")
    if (!formData.email.trim() || !formData.email.includes("@")) next.email = t("supplierForm.errors.emailInvalid")
    if (formData.phone && !validatePhoneNumber(formData.phone)) next.phone = t("supplierForm.errors.phoneFormat")
    if (formData.minOrderQuantity >= formData.maxOrderQuantity) next.maxOrder = t("supplierForm.errors.quantityRange")
    setErrors(next)
    const first = (["name", "email", "phone", "maxOrder"] as const).find(field => next[field])
    if (first) fieldRefs.current[first]?.focus()
    return !first
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validateForm()) return
    try {
      const supplierData: SupplierFormData = {
        name: formData.name.trim(),
        email: formData.email.trim(),
        phone: formData.phone.trim(),
        address: formData.address.trim(),
        leadTime: formData.leadTime,
        minOrderQuantity: formData.minOrderQuantity,
        maxOrderQuantity: formData.maxOrderQuantity,
        isActive: formData.isActive,
        products: selectedProducts.map(p => p.name).join(';'),
      }
      draft.markSubmitted()
      onSubmit(supplierData)
    } catch (error: unknown) {
      console.error('Erreur:', error)
      toast({
        variant: "destructive",
        title: t("supplierForm.errors.genericTitle"),
        description: error instanceof Error && error.message ? error.message : t("supplierForm.errors.generic"),
      })
    }
  }

  const handleInputChange = (field: string, value: string | number | boolean) => {
    setFormData(prev => ({ ...prev, [field]: value }))
  }
  const clearError = (field: ErrorField) => setErrors(prev => (prev[field] ? { ...prev, [field]: undefined } : prev))

  const addProduct = (product: ProductOption) => {
    setSelectedProducts(prev => (prev.some(p => p.id === product.id) ? prev : [...prev, product]))
    setProductSearch("")
    setActiveIndex(0)
  }

  const removeProduct = (id: number) => {
    setSelectedProducts(prev => prev.filter(p => p.id !== id))
  }

  const filteredProducts = allProducts.filter(p =>
    p.name.toLowerCase().includes(productSearch.toLowerCase()) &&
    !selectedProducts.some(s => s.id === p.id)
  ).slice(0, 20)
  const listOpen = showProductDropdown && (filteredProducts.length > 0 || productSearch.trim() !== "")
  const optionId = (index: number) => `${ids.listbox}-${index}`

  const onProductKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      setShowProductDropdown(true)
      if (filteredProducts.length === 0) return
      const step = event.key === "ArrowDown" ? 1 : -1
      setActiveIndex(index => (index + step + filteredProducts.length) % filteredProducts.length)
    } else if (event.key === "Enter" && listOpen && filteredProducts[activeIndex]) {
      event.preventDefault()
      addProduct(filteredProducts[activeIndex])
    } else if (event.key === "Escape" && listOpen) {
      event.preventDefault()
      event.stopPropagation()
      setShowProductDropdown(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <DraftNotice restoredAt={draft.restoredAt} onDiscard={resetDraft} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={ids.name} label={t("supplierForm.name")} error={errors.name}>
          <Input
            id={ids.name}
            ref={element => { fieldRefs.current.name = element }}
            value={formData.name}
            onChange={(e) => { handleInputChange("name", e.target.value); clearError("name") }}
            placeholder={t("supplierForm.namePlaceholder")}
            required
            aria-invalid={Boolean(errors.name)}
            aria-describedby={describedBy(ids.name, errors.name)}
          />
        </Field>
        <Field id={ids.email} label={t("supplierForm.email")} error={errors.email}>
          <Input
            id={ids.email}
            ref={element => { fieldRefs.current.email = element }}
            type="email"
            autoComplete="off"
            value={formData.email}
            onChange={(e) => { handleInputChange("email", e.target.value); clearError("email") }}
            placeholder={t("supplierForm.emailPlaceholder")}
            required
            aria-invalid={Boolean(errors.email)}
            aria-describedby={describedBy(ids.email, errors.email)}
          />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={ids.phone} label={t("supplierForm.phone")} error={errors.phone} hint={t("supplierForm.phoneHint")}>
          <Input
            id={ids.phone}
            ref={element => { fieldRefs.current.phone = element }}
            type="tel"
            inputMode="tel"
            value={formData.phone}
            onChange={(e) => {
              const formattedNumber = formatPhoneNumber(e.target.value)
              handleInputChange("phone", formattedNumber)
              // Un numéro complet mais hors des préfixes autorisés est signalé tout de suite.
              setErrors(prev => ({
                ...prev,
                phone: formattedNumber.length >= 17 && !validatePhoneNumber(formattedNumber) ? t("supplierForm.errors.phoneFormat") : undefined,
              }))
            }}
            placeholder={t("supplierForm.phonePlaceholder")}
            aria-invalid={Boolean(errors.phone)}
            aria-describedby={describedBy(ids.phone, errors.phone, true)}
          />
        </Field>
        <Field id={ids.leadTime} label={t("supplierForm.leadTime")}>
          <Input
            id={ids.leadTime}
            type="number"
            min="1"
            value={formData.leadTime}
            onChange={(e) => handleInputChange("leadTime", parseInt(e.target.value) || 1)}
          />
        </Field>
      </div>

      <Field id={ids.address} label={t("supplierForm.address")}>
        <Textarea
          id={ids.address}
          value={formData.address}
          onChange={(e) => handleInputChange("address", e.target.value)}
          placeholder={t("supplierForm.addressPlaceholder")}
          rows={3}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={ids.minOrder} label={t("supplierForm.minOrder")}>
          <Input
            id={ids.minOrder}
            type="number"
            min="1"
            value={formData.minOrderQuantity}
            onChange={(e) => { handleInputChange("minOrderQuantity", parseInt(e.target.value) || 1); clearError("maxOrder") }}
          />
        </Field>
        <Field id={ids.maxOrder} label={t("supplierForm.maxOrder")} error={errors.maxOrder}>
          <Input
            id={ids.maxOrder}
            ref={element => { fieldRefs.current.maxOrder = element }}
            type="number"
            min="1"
            value={formData.maxOrderQuantity}
            onChange={(e) => { handleInputChange("maxOrderQuantity", parseInt(e.target.value) || 1); clearError("maxOrder") }}
            aria-invalid={Boolean(errors.maxOrder)}
            aria-describedby={describedBy(ids.maxOrder, errors.maxOrder)}
          />
        </Field>
      </div>

      {/* ── Sélection des produits fournis ────────────────────────────────── */}
      <div className="space-y-2">
        <Label htmlFor={ids.products}>{t("supplierForm.products")}</Label>

        {selectedProducts.length > 0 && (
          <ul aria-label={t("supplierForm.productsSelected")} className="flex flex-wrap gap-2">
            {selectedProducts.map(p => (
              <li key={p.id} className="inline-flex items-center gap-1 rounded-full bg-(--md-primary-container) py-1 pl-3 pr-1 text-sm text-(--md-on-primary-container)">
                {p.name}{p.unite_mesure ? ` (${p.unite_mesure})` : ''}
                <button
                  type="button"
                  onClick={() => removeProduct(p.id)}
                  aria-label={t("supplierForm.removeProduct", { name: p.name })}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-(--md-on-primary-container)/10 focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <X aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {productQuery.isLoading && <p role="status" className="text-sm text-muted-foreground">{t("supplierForm.productsLoading")}</p>}
        {productQuery.isError && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          <span>{t("supplierForm.productsError")}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void productQuery.refetch()}>{t("supplierForm.retry")}</Button>
        </div>}
        <div className="relative">
          <Input
            id={ids.products}
            role="combobox"
            aria-expanded={listOpen}
            aria-controls={ids.listbox}
            aria-autocomplete="list"
            aria-activedescendant={listOpen && filteredProducts[activeIndex] ? optionId(activeIndex) : undefined}
            autoComplete="off"
            placeholder={t("supplierForm.productsSearchPlaceholder")}
            disabled={productQuery.isLoading || productQuery.isError}
            value={productSearch}
            onChange={(e) => { setProductSearch(e.target.value); setShowProductDropdown(true); setActiveIndex(0) }}
            onFocus={() => setShowProductDropdown(true)}
            onBlur={() => setTimeout(() => setShowProductDropdown(false), 200)}
            onKeyDown={onProductKeyDown}
          />
          {listOpen && (
            <ul
              id={ids.listbox}
              role="listbox"
              aria-label={t("supplierForm.productsSearch")}
              className="absolute z-50 mt-1 max-h-48 w-full overflow-y-auto rounded-md border border-border bg-(--md-surface-container) py-1 shadow-lg"
            >
              {filteredProducts.length === 0 ? (
                <li role="presentation" className="px-3 py-2 text-sm text-muted-foreground">{t("supplierForm.productsNone")}</li>
              ) : filteredProducts.map((p, index) => (
                <li
                  key={p.id}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === activeIndex}
                  className="flex cursor-pointer items-center justify-between px-3 py-2 text-sm aria-selected:bg-(--md-primary-container) aria-selected:text-(--md-on-primary-container)"
                  onMouseDown={(event) => { event.preventDefault(); addProduct(p) }}
                  onMouseEnter={() => setActiveIndex(index)}
                >
                  <span>{p.name}</span>
                  {p.unite_mesure && <span className="text-xs text-muted-foreground">{p.unite_mesure}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <Switch
          id={ids.active}
          checked={formData.isActive}
          onCheckedChange={(checked) => handleInputChange("isActive", checked)}
        />
        <Label htmlFor={ids.active}>{t("supplierForm.active")}</Label>
      </div>

      <div className="flex flex-wrap justify-end gap-2 pt-4">
        <Button type="button" variant="outlined" onClick={cancel}>
          {t("supplierForm.cancel")}
        </Button>
        <Button type="submit" disabled={isLoading}>
          {supplier ? t("supplierForm.update") : t("supplierForm.create")}
        </Button>
      </div>
    </form>
  )
}
