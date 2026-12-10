import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Ban, CheckCircle2, Clock, LoaderCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

type Tone = "warning" | "success" | "danger" | "neutral"

/** Statuts de document renvoyés par l'API (bon de commande, vente). */
const DOCUMENT_STATUS: Record<string, { key: string; tone: Tone; icon: ReactNode }> = {
  "En attente": { key: "pending", tone: "warning", icon: <Clock /> },
  "Livré": { key: "delivered", tone: "success", icon: <CheckCircle2 /> },
  "Annulé": { key: "cancelled", tone: "danger", icon: <Ban /> },
}

const PAYMENT_STATUS: Record<string, { key: string; tone: Tone }> = {
  "Non payé": { key: "unpaid", tone: "danger" },
  "Partiel": { key: "partial", tone: "warning" },
  "Payé": { key: "paid", tone: "success" },
}

export function DocumentStatusPill({ status }: { status: string | null | undefined }) {
  const { t } = useTranslation()
  if (!status) return <span className="text-muted-foreground">—</span>
  const cfg = DOCUMENT_STATUS[status]
  if (!cfg) return <span className="ops-pill" data-tone="neutral">{status}</span>
  return <span className="ops-pill gap-1 [&_svg]:size-3" data-tone={cfg.tone}>{cfg.icon}{t(`ledger.status.${cfg.key}`)}</span>
}

export function PaymentStatusPill({ status }: { status: string }) {
  const { t } = useTranslation()
  const cfg = PAYMENT_STATUS[status] ?? PAYMENT_STATUS["Non payé"]
  return <span className="ops-pill" data-tone={cfg.tone}>{t(`ledger.payment.${cfg.key}`)}</span>
}

/** Filtre segmenté générique : boutons à bascule dans un groupe nommé. */
export function SegmentFilter<V extends string>({ value, onChange, label, options }: {
  value: V; onChange: (value: V) => void; label: string; options: readonly { value: V; label: string }[]
}) {
  return <div className="ops-filter-buttons" role="group" aria-label={label}>
    {options.map(option => (
      <Button key={option.value || "all"} type="button" variant="text" size="sm" aria-pressed={value === option.value}
        onClick={() => onChange(option.value)} className="h-8 px-3">
        {option.label}
      </Button>
    ))}
  </div>
}

/** Filtre segmenté par statut de document : "" = tous. */
export function StatusFilter({ value, onChange, label, allLabel }: {
  value: string; onChange: (value: string) => void; label: string; allLabel: string
}) {
  const { t } = useTranslation()
  const options: { value: string; label: string }[] = [
    { value: "", label: allLabel },
    ...Object.entries(DOCUMENT_STATUS).map(([status, cfg]) => ({ value: status, label: t(`ledger.status.${cfg.key}`) })),
  ]
  return <SegmentFilter value={value} onChange={onChange} label={label} options={options} />
}

export function ConfirmDeleteDialog({ open, pending, onCancel, onConfirm }: {
  open: boolean; pending?: boolean; onCancel: () => void; onConfirm: () => void
}) {
  const { t } = useTranslation()
  return <Dialog open={open} onOpenChange={next => { if (!next) onCancel() }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{t("ledger.deleteTitle")}</DialogTitle>
        <DialogDescription>{t("ledger.deleteText")}</DialogDescription>
      </DialogHeader>
      <DialogFooter className="gap-2">
        <Button variant="text" onClick={onCancel}>{t("ledger.cancel")}</Button>
        <Button variant="destructive" onClick={onConfirm} disabled={pending}>
          {pending && <LoaderCircle className="animate-spin" />}{t("ledger.deleteConfirm")}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

/** Faits clés d'un document, en liste de définitions. */
export function DetailFacts({ items }: { items: { label: string; value: ReactNode }[] }) {
  return <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
    {items.map(item => (
      <div key={item.label} className="space-y-1">
        <dt className="text-xs text-muted-foreground">{item.label}</dt>
        <dd className="text-sm font-medium">{item.value ?? "—"}</dd>
      </div>
    ))}
  </dl>
}
