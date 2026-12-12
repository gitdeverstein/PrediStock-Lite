import { useTranslation } from "react-i18next"
import { TriangleAlert, X } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { modelLabel, type AssignmentNotice, type LlmModel } from "@/lib/llm-config"

interface Props {
  notice: AssignmentNotice
  models: LlmModel[]
  busy: boolean
  onUseForOcr: (model: string) => void
  onDismiss: () => void
}

/** Alerte quand l'OCR a été refusé et que le modèle est parti au chat : ce qui s'est passé, pourquoi, que faire. */
export function LlmAssignmentAlert({ notice, models, busy, onUseForOcr, onDismiss }: Props) {
  const { t } = useTranslation()
  const key = notice.kind === "unconfirmed" ? "unconfirmed" : "noVision"
  const model = modelLabel(models, notice.model)
  return (
    <Alert className="space-y-3 border-(--md-primary)">
      <TriangleAlert className="size-4" aria-hidden="true" />
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <AlertTitle>{t(`settingsPage.ai.assign.result.${key}Title`)}</AlertTitle>
          <Button type="button" variant="text" size="sm" onClick={onDismiss} aria-label={t("settingsPage.ai.assign.result.dismiss")}>
            <X aria-hidden="true" />
          </Button>
        </div>
        <AlertDescription className="space-y-2">
          <p>{t(`settingsPage.ai.assign.result.${key}`, { model })}</p>
          {notice.replaced && <p>{t("settingsPage.ai.assign.result.replaced", { model: modelLabel(models, notice.replaced) })}</p>}
          <p className="text-muted-foreground">{t("settingsPage.ai.assign.result.chatNote")}</p>
          <p className="text-muted-foreground">{t("settingsPage.ai.assign.result.limit")}</p>
        </AlertDescription>
        {notice.suggestions.length > 0 ? (
          <div className="space-y-2">
            <p className="text-sm font-medium">{t("settingsPage.ai.assign.result.suggestions")}</p>
            <div className="flex flex-wrap gap-2">
              {notice.suggestions.map(id => (
                <Button key={id} type="button" variant="tonal" size="sm" disabled={busy} onClick={() => onUseForOcr(id)}>
                  {t("settingsPage.ai.assign.result.useForOcr", { model: modelLabel(models, id) })}
                </Button>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-sm">{t("settingsPage.ai.assign.result.noSuggestion")}</p>
        )}
      </div>
    </Alert>
  )
}
