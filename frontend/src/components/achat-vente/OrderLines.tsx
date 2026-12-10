import { useId } from "react"
import { useTranslation } from "react-i18next"
import { Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import type { CreateLigneData } from "@/types/achatVente"
import type { ProductSearchOption } from "@/services/achatVenteService"
import { formatAmount } from "./format"

interface Props<L extends CreateLigneData> {
  lines: L[];
  products: ProductSearchOption[];
  onAdd: () => void;
  onRemove: (index: number) => void;
  onUpdate: (index: number, data: Partial<CreateLigneData>) => void;
  /** Ventes : affiche le stock et désactive les articles épuisés. */
  showStock?: boolean;
  /** Achats : bouton de création de produit à côté du choix d'article. */
  onCreateProduct?: () => void;
  total: number;
}

const optionValue = (p: ProductSearchOption) => `${p.is_deriv ? 'dv' : 'pr'}-${p.id}`

/** Lignes d'un bon de commande ou d'une vente : article, quantité, prix unitaire, total. */
export function OrderLines<L extends CreateLigneData>({ lines, products, onAdd, onRemove, onUpdate, showStock, onCreateProduct, total }: Props<L>) {
  const { t } = useTranslation()
  const baseId = useId()

  const select = (idx: number, val: string) => {
    if (!val) return
    const [type, idStr] = val.split('-')
    const id = Number(idStr)
    const selected = products.find((p) => (type === 'dv' ? p.is_deriv && p.id === id : !p.is_deriv && p.id === id))
    const price = selected?.price || 0
    if (type === 'dv') onUpdate(idx, { produit_dv: id, produit: selected?.parent_id || null, prix_unitaire: Number(price) })
    else onUpdate(idx, { produit: id, produit_dv: null, prix_unitaire: Number(price) })
  }

  return <section className="space-y-3" aria-labelledby={`${baseId}-title`}>
    <div className="flex items-center justify-between gap-2 border-b pb-2">
      <h3 id={`${baseId}-title`} className="text-title font-semibold">{t("ledger.lines.title")}</h3>
      <Button type="button" variant="tonal" size="sm" onClick={onAdd}><Plus />{t("ledger.lines.add")}</Button>
    </div>

    <ol className="space-y-3">
      {lines.map((line, idx) => {
        const id = `${baseId}-${idx}`
        return <li key={idx} className="grid gap-3 rounded-lg border bg-(--md-surface-container-low) p-3 md:grid-cols-[minmax(0,3fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto_auto] md:items-end">
          <div className="space-y-1.5">
            <label htmlFor={`${id}-product`} className="text-sm font-medium">{t("ledger.lines.product")}</label>
            <div className="flex gap-2">
              <NativeSelect id={`${id}-product`} value={line.produit_dv ? `dv-${line.produit_dv}` : (line.produit ? `pr-${line.produit}` : "")}
                onChange={e => select(idx, e.target.value)}>
                <option value="">{t("ledger.lines.choose")}</option>
                {products.map((p) => (
                  <option key={optionValue(p)} value={optionValue(p)} disabled={showStock && p.stock !== undefined && p.stock <= 0}>
                    {p.is_deriv ? t("ledger.lines.variant", { name: p.name }) : p.name}
                    {showStock ? ` (${t("ledger.lines.stock", { stock: p.stock })})` : ""} — {formatAmount(p.price)}
                  </option>
                ))}
              </NativeSelect>
              {onCreateProduct && <Button type="button" variant="outlined" size="icon" className="shrink-0" onClick={onCreateProduct} aria-label={t("ledger.lines.createProduct")}><Plus /></Button>}
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${id}-qty`} className="text-sm font-medium">{t("ledger.lines.quantity")}</label>
            <Input id={`${id}-qty`} type="number" step="0.001" inputMode="decimal" className="text-right tabular-nums" value={line.quantite}
              onChange={e => onUpdate(idx, { quantite: parseFloat(e.target.value) || 0 })} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${id}-price`} className="text-sm font-medium">{t("ledger.lines.unitPrice")}</label>
            <Input id={`${id}-price`} type="number" inputMode="numeric" className="text-right tabular-nums" value={line.prix_unitaire}
              onChange={e => onUpdate(idx, { prix_unitaire: Number(e.target.value) })} />
          </div>
          <p className="flex h-10 items-center justify-end font-semibold tabular-nums md:min-w-28">
            <span className="sr-only">{t("ledger.lines.lineTotal")} : </span>{formatAmount(line.quantite * line.prix_unitaire)}
          </p>
          {lines.length > 1
            ? <Button type="button" variant="text" size="icon" className="justify-self-end text-destructive" onClick={() => onRemove(idx)} aria-label={t("ledger.lines.removeLine", { index: idx + 1 })}><Trash2 /></Button>
            : <span aria-hidden="true" className="hidden w-10 md:block" />}
        </li>
      })}
    </ol>

    <dl className="flex items-end justify-between gap-4 rounded-lg bg-(--md-primary-container) p-4 text-(--md-on-primary-container)">
      <div>
        <dt className="text-sm">{t("ledger.lines.count")}</dt>
        <dd className="text-title font-semibold tabular-nums">{lines.reduce((s, l) => s + l.quantite, 0)}</dd>
      </div>
      <div className="text-right">
        <dt className="text-sm">{t("ledger.lines.total")}</dt>
        <dd className="ops-number">{formatAmount(total)}</dd>
      </div>
    </dl>
  </section>
}
