import { useTranslation } from "react-i18next"
import "@/operations.css"
import { Skeleton } from "@/components/ui/skeleton"

/** Squelette du tableau de bord : même grille que la page chargée, couleurs des jetons. */
export function DashboardSkeleton() {
  const { t } = useTranslation()
  return (
    <div className="ops-page space-y-6" role="status" aria-busy="true">
      <span className="sr-only">{t("shell.loadingPage")}</span>
      <div aria-hidden="true" className="space-y-6 motion-reduce:[&_*]:animate-none">
        <div className="space-y-2">
          <Skeleton className="h-10 w-1/3" />
          <Skeleton className="h-5 w-2/3" />
        </div>

        <div className="ops-grid">
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="ops-metric">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-8 w-1/3" />
              <Skeleton className="h-3 w-2/3" />
            </div>
          ))}
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {[0, 1].map(i => (
            <div key={i} className="ops-surface space-y-4 p-6">
              <Skeleton className="h-6 w-1/2" />
              <Skeleton className="h-64 w-full" />
            </div>
          ))}
        </div>

        <div className="ops-surface space-y-4 p-6">
          <Skeleton className="h-6 w-1/3" />
          {[0, 1, 2].map(i => (
            <div key={i} className="flex items-center gap-4 rounded-lg border border-border p-4">
              <Skeleton className="size-12 shrink-0" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-24" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
