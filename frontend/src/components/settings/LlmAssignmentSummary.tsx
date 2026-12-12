import { useState } from "react"
import { useTranslation } from "react-i18next"
import { LoaderCircle, TriangleAlert } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { useLlmMutations } from "@/hooks/useLlmConfig"
import { errorTextKey, LLM_FEATURES, llmErrorCode, modelLabel, type LlmConfigState, type LlmFeature } from "@/lib/llm-config"

/** « OCR : <modèle> · Chat : <modèle> » : l'état courant des deux usages, avec retrait possible et lien vers la consommation. */
export function LlmAssignmentSummary({ state, usageAnchor }: { state: LlmConfigState; usageAnchor: string }) {
  const { t } = useTranslation()
  const { unassign } = useLlmMutations()
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [removing, setRemoving] = useState<LlmFeature | null>(null)

  const remove = (feature: LlmFeature) => {
    setErrorCode(null)
    setRemoving(feature)
    unassign.mutate(feature, {
      onError: error => setErrorCode(llmErrorCode(error)),
      onSettled: () => setRemoving(null),
    })
  }

  return (
    <div className="space-y-3" aria-label={t("settingsPage.ai.assign.summaryTitle")} role="group">
      <ul className="flex flex-wrap items-stretch gap-3">
        {LLM_FEATURES.map(feature => {
          const current = state.assignments[feature]
          return (
            <li key={feature} className="flex min-w-0 flex-1 basis-60 items-center justify-between gap-3 rounded-(--md-radius-md) border bg-(--md-surface-container-low) px-4 py-3 text-sm">
              <span className="min-w-0">
                <span className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">{t(`settingsPage.ai.assign.label_${feature}`)}</span>
                <span className="block break-all font-medium">{current ? modelLabel(state.models, current.model) : t("settingsPage.ai.assign.notConfigured")}</span>
              </span>
              {current && !state.singleModel && (
                <Button type="button" variant="text" size="sm" onClick={() => remove(feature)} disabled={unassign.isPending}
                  aria-label={t("settingsPage.ai.assign.removeAria", { feature: t(`settingsPage.ai.assign.label_${feature}`) })}>
                  {removing === feature && <LoaderCircle className="animate-spin" aria-hidden="true" />}
                  {t("settingsPage.ai.assign.remove")}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      {state.lostFeatures.map(feature => (
        <Alert key={feature} variant="destructive" className="flex items-start gap-2">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <AlertDescription>{t(`settingsPage.ai.assign.lost_${feature}`)}</AlertDescription>
        </Alert>
      ))}
      {state.ocrForcedByEnv && <p className="text-sm text-muted-foreground">{t("settingsPage.ai.assign.ocrForced")}</p>}
      <div aria-live="polite">
        {errorCode && <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">{t(errorTextKey(errorCode))}</p>}
      </div>
      <a href={`#${usageAnchor}`} className="inline-block text-sm text-(--md-primary) underline underline-offset-4">{t("settingsPage.ai.assign.usageLink")}</a>
    </div>
  )
}
