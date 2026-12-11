import { useTranslation } from "react-i18next"
import { History } from "lucide-react"
import { Button } from "@/components/ui/button"

/** Annonce qu'une saisie précédente a été reprise, avec un moyen d'y renoncer. */
export function DraftNotice({ restoredAt, onDiscard }: { restoredAt: number | null; onDiscard: () => void }) {
  const { t, i18n } = useTranslation()
  if (restoredAt === null) return null
  const when = new Intl.DateTimeFormat(i18n.language, { dateStyle: "short", timeStyle: "short" }).format(restoredAt)
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-outline-variant bg-surface-container-low p-3 text-sm">
      <span className="flex items-center gap-2"><History className="size-4 shrink-0" aria-hidden="true" />{t("drafts.restored", { when })}</span>
      <Button type="button" variant="text" size="sm" onClick={onDiscard}>{t("drafts.discard")}</Button>
    </div>
  )
}
