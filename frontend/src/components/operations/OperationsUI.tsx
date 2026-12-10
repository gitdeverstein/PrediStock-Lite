import type { ReactNode } from "react"

export function OperationsHeading({ section, title, description, actions }: {
  section: string; title: string; description: string; actions?: ReactNode
}) {
  return <div className="ops-heading" data-enter>
    <div className="min-w-0">
      <p className="ops-eyebrow">{section}</p>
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