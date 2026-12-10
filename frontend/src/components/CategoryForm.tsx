import { API_ORIGIN, apiFetch } from "@/lib/api-client"
import { useId, useRef, useState, type FormEvent } from "react"
import { useTranslation } from "react-i18next"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DetailFacts } from "@/components/achat-vente/LedgerUI"
import { toast } from "@/components/ui/use-toast"
import { Category as CategoryType } from "@/types/types"

interface CategoryFormProps {
  onClose: () => void
  onSubmit: (data: CategoryType) => void
  initialData?: CategoryType | null
}

/** Creates or edits a category in two steps: fill in, then confirm what will be sent. */
export function CategoryForm({ onClose, onSubmit, initialData }: CategoryFormProps) {
  const { t } = useTranslation()
  const id = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const editing = !!initialData
  const [name, setName] = useState(initialData?.name || "")
  const [description, setDescription] = useState(initialData?.description || "")
  const [step, setStep] = useState<"edit" | "confirm">("edit")
  const [nameMissing, setNameMissing] = useState(false)
  const [loading, setLoading] = useState(false)

  const goToConfirm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!name.trim()) {
      setNameMissing(true)
      nameRef.current?.focus()
      return
    }
    setStep("confirm")
  }

  const handleConfirmSave = async () => {
    setLoading(true)
    try {
      const payload: { name: string; description: string; is_active?: boolean } = {
        name: name.trim(),
        description: description.trim() || "",
      }
      // is_active is only sent on update.
      if (initialData) payload.is_active = initialData.is_active

      const baseUrl = `${API_ORIGIN}/api/catalogue/categories`
      const url = initialData?.id ? `${baseUrl}/${initialData.id}/` : `${baseUrl}/`
      const response = await apiFetch(url, {
        method: initialData ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json",
          "Authorization": `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify(payload),
      })
      const responseData = await response.json()

      if (!response.ok) {
        // DRF validation errors, plain or wrapped in StandardResponse.
        const errorSource = responseData.data || responseData
        if (errorSource && typeof errorSource === "object" && !errorSource.success) {
          const errorItems = errorSource.data || errorSource
          if (typeof errorItems === "object") {
            const errors = Object.entries(errorItems)
              .map(([field, msgs]) => `${field}: ${Array.isArray(msgs) ? msgs.join(", ") : msgs}`)
              .join(" | ")
            if (errors) throw new Error(errors)
          }
        }
        throw new Error(responseData.message || responseData.detail || t("categoryForm.unknownError"))
      }

      if (responseData.success) {
        toast({
          title: t(editing ? "categoryForm.updated" : "categoryForm.created"),
          description: t("categoryForm.savedText", { name: payload.name }),
        })
        onSubmit(responseData.data)
        onClose()
      } else {
        throw new Error(responseData.message || t("categoryForm.unknownError"))
      }
    } catch (error: unknown) {
      console.error("Category save failed:", error)
      toast({
        title: t("categoryForm.error"),
        description: error instanceof Error ? error.message : t("categoryForm.unknownError"),
        variant: "destructive",
      })
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open onOpenChange={next => { if (!next && !loading) onClose() }}>
      <DialogContent className="sm:max-w-lg">
        {step === "edit" ? (
          <>
            <DialogHeader>
              <DialogTitle>{t(editing ? "categoryForm.titleEdit" : "categoryForm.titleNew")}</DialogTitle>
              <DialogDescription>{t("categoryForm.description")}</DialogDescription>
            </DialogHeader>
            <form className="space-y-4" onSubmit={goToConfirm} noValidate>
              <div className="space-y-2">
                <Label htmlFor={`${id}-name`}>{t("categoryForm.name")}</Label>
                <Input ref={nameRef} id={`${id}-name`} value={name} required autoComplete="off"
                  placeholder={t("categoryForm.namePlaceholder")}
                  aria-invalid={nameMissing || undefined} aria-describedby={nameMissing ? `${id}-name-error` : undefined}
                  onChange={event => { setName(event.target.value); if (event.target.value.trim()) setNameMissing(false) }} />
                {nameMissing && <p id={`${id}-name-error`} className="text-sm text-destructive">{t("categoryForm.nameRequired")}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${id}-description`}>
                  {t("categoryForm.descriptionLabel")} <span className="font-normal text-muted-foreground">{t("categoryForm.optional")}</span>
                </Label>
                <Textarea id={`${id}-description`} value={description} placeholder={t("categoryForm.descriptionPlaceholder")}
                  onChange={event => setDescription(event.target.value)} />
              </div>
              <DialogFooter>
                <Button type="button" variant="outlined" onClick={onClose}>{t("categoryForm.cancel")}</Button>
                <Button type="submit">{t("categoryForm.next")}</Button>
              </DialogFooter>
            </form>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t(editing ? "categoryForm.confirmTitleEdit" : "categoryForm.confirmTitleNew")}</DialogTitle>
              <DialogDescription>{t("categoryForm.confirmDescription")}</DialogDescription>
            </DialogHeader>
            <DetailFacts items={[
              ...(initialData?.id ? [{ label: t("categoryForm.factId"), value: initialData.id }] : []),
              { label: t("categoryForm.factName"), value: name.trim() },
              { label: t("categoryForm.factDescription"), value: description.trim() || null },
            ]} />
            <DialogFooter>
              <Button type="button" variant="outlined" onClick={() => setStep("edit")} disabled={loading}>{t("categoryForm.back")}</Button>
              <Button type="button" onClick={() => void handleConfirmSave()} disabled={loading} aria-busy={loading}>
                {loading
                  ? <><Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />{t("categoryForm.saving")}</>
                  : t(editing ? "categoryForm.confirmEdit" : "categoryForm.confirmNew")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
