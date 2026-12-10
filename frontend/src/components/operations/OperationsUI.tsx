import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"

export function OperationsHeading({ title, description, actions }: {
  title: string; description: string; actions?: ReactNode
}) {
  return <div className="ops-heading" data-enter>
    <div className="min-w-0">
      <h1>{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{description}</p>
    </div>
    {actions && <div className="ops-actions">{actions}</div>}
  </div>
}

export function OperationsMetric({ label, value, note, icon }: {
  label: string; value: ReactNode; note?: ReactNode; icon: ReactNode
}) {
  return <div className="ops-metric">
    <div className="flex items-center justify-between gap-2">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <span aria-hidden="true" className="ops-metric-icon">{icon}</span>
    </div>
    <p className="ops-number">{value}</p>
    {note && <p className="text-xs text-muted-foreground">{note}</p>}
  </div>
}

/** Carte « Alertes stock » partagée : deux tuiles Faible / Critique sur les conteneurs de statut. */
export function StockAlertsMetric({ low, critical, note }: {
  low: ReactNode; critical: ReactNode; note?: ReactNode
}) {
  const { t } = useTranslation()
  return <div className="ops-metric">
    <div className="flex items-start justify-between gap-2">
      <div>
        <p className="text-sm font-medium text-muted-foreground">{t("ui.alertsMetric.title")}</p>
        <p className="text-xs text-muted-foreground">{t("ui.alertsMetric.subtitle")}</p>
      </div>
      <span aria-hidden="true" className="ops-metric-icon" data-tone="warning"><AlertTriangle /></span>
    </div>
    <dl className="grid grid-cols-2 gap-2">
      <div className="rounded-lg bg-(--md-warning-container) px-3 py-2 text-(--md-on-warning-container)">
        <dt className="text-xs font-medium">{t("ui.alertsMetric.low")}</dt>
        <dd className="ops-number">{low}</dd>
      </div>
      <div className="rounded-lg bg-(--md-error-container) px-3 py-2 text-(--md-on-error-container)">
        <dt className="text-xs font-medium">{t("ui.alertsMetric.critical")}</dt>
        <dd className="ops-number">{critical}</dd>
      </div>
    </dl>
    {note && <p className="text-xs text-muted-foreground">{note}</p>}
  </div>
}

/** Pages visibles autour de la page courante (fenêtre de 5). */
function visiblePages(page: number, totalPages: number): number[] {
  if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i + 1)
  let start = Math.max(1, page - 2)
  let end = Math.min(totalPages, page + 2)
  if (page <= 3) end = Math.min(totalPages, 5)
  if (page >= totalPages - 2) start = Math.max(1, totalPages - 4)
  return Array.from({ length: end - start + 1 }, (_, i) => start + i)
}

/** Pagination nommée : résumé facultatif à gauche, boutons précédente / numéros / suivante à droite. */
export function PageControls({ page, totalPages, onPageChange, label, summary }: {
  page: number; totalPages: number; onPageChange: (page: number) => void; label: string; summary?: ReactNode
}) {
  const { t } = useTranslation()
  if (!summary && totalPages <= 1) return null
  const pages = visiblePages(page, totalPages)
  const first = pages[0] ?? 1
  const last = pages[pages.length - 1] ?? 1
  const pageButton = (target: number) => (
    <Button key={target} variant={target === page ? "filled" : "outlined"} size="sm"
      onClick={() => onPageChange(target)} className="h-9 min-w-9 px-2 text-xs"
      aria-label={t("ui.pager.goTo", { page: target })}
      aria-current={target === page ? "page" : undefined}>
      {target}
    </Button>
  )
  return <nav aria-label={label} className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-4">
    {summary && <p className="text-sm text-muted-foreground">{summary}</p>}
    {totalPages > 1 && <div className="ml-auto flex flex-wrap items-center gap-1">
      <Button variant="outlined" size="sm" onClick={() => onPageChange(page - 1)} disabled={page <= 1}
        className="h-9 w-9 p-0" aria-label={t("ui.pager.previous")}>
        <ChevronLeft className="h-4 w-4" />
      </Button>
      {first > 1 && <>{pageButton(1)}{first > 2 && <span aria-hidden="true" className="px-1 text-sm text-muted-foreground">…</span>}</>}
      {pages.map(pageButton)}
      {last < totalPages && <>{last < totalPages - 1 && <span aria-hidden="true" className="px-1 text-sm text-muted-foreground">…</span>}{pageButton(totalPages)}</>}
      <Button variant="outlined" size="sm" onClick={() => onPageChange(page + 1)} disabled={page >= totalPages}
        className="h-9 w-9 p-0" aria-label={t("ui.pager.next")}>
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>}
  </nav>
}
