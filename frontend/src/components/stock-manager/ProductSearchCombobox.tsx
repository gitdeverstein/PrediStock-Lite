import { useId, useState, type KeyboardEvent } from "react"
import { useTranslation } from "react-i18next"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { CreateProductData } from "@/types/types"

/**
 * Champ de recherche produit/variante des entrées et sorties manuelles.
 * Purement visuel : la recherche (appel API) et la sélection restent chez l'appelant.
 */
export function ProductSearchCombobox({ value, onValueChange, results, onSelect }: {
  value: string
  onValueChange: (value: string) => void
  results: CreateProductData[]
  onSelect: (product: CreateProductData) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const listboxId = `${id}-listbox`
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const listOpen = open && value.trim() !== ""
  const optionId = (index: number) => `${id}-option-${index}`

  const choose = (product: CreateProductData) => {
    setOpen(false)
    onSelect(product)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault()
      setOpen(true)
      setActiveIndex(index => Math.min(index + 1, Math.max(results.length - 1, 0)))
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      setActiveIndex(index => Math.max(index - 1, 0))
    } else if (event.key === "Enter" && listOpen && results[activeIndex]) {
      event.preventDefault()
      choose(results[activeIndex])
    } else if (event.key === "Escape" && listOpen) {
      event.preventDefault()
      setOpen(false)
    }
  }

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{t("stockManager.search.label")}</Label>
      <div className="relative">
        <Input
          id={id}
          role="combobox"
          aria-expanded={listOpen}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={listOpen && results[activeIndex] ? optionId(activeIndex) : undefined}
          autoComplete="off"
          placeholder={t("stockManager.search.placeholder")}
          value={value}
          onChange={event => { onValueChange(event.target.value); setOpen(true); setActiveIndex(0) }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKeyDown}
        />
        {listOpen && (
          <ul
            id={listboxId}
            role="listbox"
            aria-label={t("stockManager.search.label")}
            className="absolute z-50 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-border bg-(--md-surface-container) py-1 shadow-lg"
          >
            {results.length === 0 ? (
              <li role="presentation" className="px-3 py-2 text-sm text-muted-foreground">{t("stockManager.search.none")}</li>
            ) : results.map((product, index) => (
              <li
                key={`${product.is_deriv ? "dv" : "pr"}-${product.id}`}
                id={optionId(index)}
                role="option"
                aria-selected={index === activeIndex}
                className="cursor-pointer px-3 py-2 text-sm aria-selected:bg-(--md-primary-container) aria-selected:text-(--md-on-primary-container)"
                onMouseDown={event => { event.preventDefault(); choose(product) }}
                onMouseEnter={() => setActiveIndex(index)}
              >
                <span className="flex items-center gap-2">
                  {product.is_deriv && (
                    <span className="ops-pill shrink-0" data-tone="neutral">{t("stockManager.search.variant")}</span>
                  )}
                  <span className="min-w-0 truncate font-medium">{product.name}</span>
                  {product.current_stock !== undefined && (
                    <span className="ml-auto shrink-0 text-xs opacity-75">{t("stockManager.search.stock", { count: product.current_stock })}</span>
                  )}
                </span>
                {product.is_deriv ? (
                  <span className="mt-0.5 block text-xs opacity-75">{t("stockManager.search.parent", { name: product.parent_name })}</span>
                ) : product.description ? (
                  <span className="mt-0.5 block truncate text-xs opacity-75">{product.description}</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
