import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { LoaderCircle, Pencil, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import API from "@/lib/api-client"
import { categoryAPI } from "@/services/api"
import type { Category } from "@/types/types"

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreate: () => void
  /** Receives the full category (with its description), ready for CategoryForm. */
  onEdit: (category: Category) => void
}

const fetchCategories = async (): Promise<Category[]> => {
  const response = await categoryAPI.getCategories()
  const list = Array.isArray(response?.data) ? response.data : []
  return [...list].sort((a, b) => a.name.localeCompare(b.name))
}

/** Lists the categories with their product count; each one opens CategoryForm in edit mode. */
export function CategoriesDialog({ open, onOpenChange, onCreate, onEdit }: Props) {
  const { t } = useTranslation()
  const [categories, setCategories] = useState<Category[]>([])
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading")
  const [openingId, setOpeningId] = useState<string | null>(null)

  // State changes only in the promise callbacks, never synchronously in the effect.
  const load = () => fetchCategories()
    .then(list => { setCategories(list); setState("ready") })
    .catch(() => setState("failed"))

  useEffect(() => {
    if (!open) return
    let active = true
    fetchCategories()
      .then(list => { if (active) { setCategories(list); setState("ready") } })
      .catch(() => { if (active) setState("failed") })
    return () => { active = false }
  }, [open])

  // The list omits the description: read the category itself so editing does not erase it.
  const edit = async (category: Category) => {
    setOpeningId(category.id)
    try {
      const response = await API.get(`catalogue/categories/${category.id}/`)
      onEdit({ ...category, ...(response.data as Partial<Category>) })
    } catch {
      onEdit(category)
    } finally {
      setOpeningId(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("products.categories.title")}</DialogTitle>
          <DialogDescription>{t("products.categories.description")}</DialogDescription>
        </DialogHeader>

        <Button variant="tonal" className="justify-self-start" onClick={onCreate}>
          <Plus aria-hidden="true" />{t("products.actions.newCategory")}
        </Button>

        {state === "loading" && (
          <p role="status" className="inline-flex items-center gap-2 py-6 text-muted-foreground">
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />{t("products.categories.loading")}
          </p>
        )}
        {state === "failed" && (
          <div role="alert" className="flex flex-wrap items-center gap-3 py-4">
            <p>{t("products.categories.failed")}</p>
            <Button variant="outlined" size="sm" onClick={() => { setState("loading"); void load() }}>{t("products.categories.retry")}</Button>
          </div>
        )}
        {state === "ready" && (categories.length === 0 ? (
          <p className="py-6 text-muted-foreground">{t("products.categories.empty")}</p>
        ) : (
          <ul className="max-h-[50vh] divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {categories.map(category => (
              <li key={category.id} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="break-words font-medium">{category.name}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {t("products.categories.count", { count: category.product_count ?? 0 })}
                    {category.is_active === false && <> · {t("products.categories.inactive")}</>}
                  </p>
                </div>
                <Button variant="text" size="icon" disabled={openingId !== null} onClick={() => void edit(category)}
                  aria-label={t("products.categories.edit", { name: category.name })}>
                  {openingId === category.id ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Pencil aria-hidden="true" />}
                </Button>
              </li>
            ))}
          </ul>
        ))}
      </DialogContent>
    </Dialog>
  )
}
