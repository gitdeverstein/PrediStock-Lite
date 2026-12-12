import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { LoaderCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useLlmMutations } from "@/hooks/useLlmConfig"
import {
  canConfirm, errorTextKey, LLM_FEATURES, llmErrorCode, modelLabel, ocrChoice,
  type LlmAssignmentResult, type LlmConfigState, type LlmFeature,
} from "@/lib/llm-config"

interface Props {
  state: LlmConfigState
  modelId: string
  onClose: () => void
  /** `result` : ce que le serveur a réellement fait (redirection vers le chat, suggestions…). */
  onAssigned: (result: LlmAssignmentResult | null) => void
  /** Élément à refocaliser à la fermeture (la boîte n'a pas de déclencheur Radix). */
  returnFocusTo: HTMLElement | null
}

/** Boîte « Utiliser <modèle> pour : OCR / Chat », ouverte quand l'administrateur choisit un modèle. À monter seulement quand un modèle est choisi. */
export function LlmAssignDialog(props: Props) {
  return (
    <Dialog open onOpenChange={open => { if (!open) props.onClose() }}>
      <DialogContent className="max-w-md" onCloseAutoFocus={event => { event.preventDefault(); props.returnFocusTo?.focus() }}>
        <AssignForm {...props} />
      </DialogContent>
    </Dialog>
  )
}

function AssignForm({ state, modelId, onClose, onAssigned }: Props) {
  const { t } = useTranslation()
  const id = useId()
  const { assign, probe } = useLlmMutations()
  const model = state.models.find(candidate => candidate.id === modelId)
  const [feature, setFeature] = useState<LlmFeature>("chat")
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [probeState, setProbeState] = useState<"yes" | "no" | null>(null)
  const pending = assign.isPending || probe.isPending

  if (!model) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>{t("settingsPage.ai.assign.goneTitle")}</DialogTitle>
          <DialogDescription>{t("settingsPage.ai.assign.gone")}</DialogDescription>
        </DialogHeader>
        <DialogFooter><Button variant="text" onClick={onClose}>{t("settingsPage.ai.assign.cancel")}</Button></DialogFooter>
      </>
    )
  }

  const choice = ocrChoice(model, state.models)
  const submit = (redirectUnconfirmed: boolean) => {
    setErrorCode(null)
    assign.mutate({ model: model.id, feature, redirectUnconfirmed }, {
      onSuccess: outcome => { onAssigned(outcome.result); onClose() },
      onError: error => setErrorCode(llmErrorCode(error)),
    })
  }
  const runProbe = () => {
    setErrorCode(null)
    setProbeState(null)
    probe.mutate(model.id, {
      onSuccess: outcome => setProbeState(outcome.probe?.state ?? null),
      onError: error => setErrorCode(llmErrorCode(error)),
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("settingsPage.ai.assign.dialogTitle", { model: model.label })}</DialogTitle>
        <DialogDescription>{t("settingsPage.ai.assign.dialogDescription")}</DialogDescription>
      </DialogHeader>
      <fieldset className="space-y-2" disabled={pending}>
        <legend className="sr-only">{t("settingsPage.ai.assign.legend")}</legend>
        {LLM_FEATURES.map(option => {
          const current = state.assignments[option]
          const disabled = option === "ocr" && choice === "unavailable"
          return (
            <label key={option}
              className="flex cursor-pointer items-start gap-3 rounded-(--md-radius-md) border px-3 py-2.5 text-sm transition-colors hover:bg-(--md-surface-container-low) has-checked:border-(--md-primary) has-checked:bg-(--md-primary-container) has-checked:text-(--md-on-primary-container) has-disabled:cursor-not-allowed has-disabled:opacity-60">
              <input type="radio" name={`${id}-feature`} value={option} checked={feature === option} disabled={disabled}
                onChange={() => { setFeature(option); setErrorCode(null) }} className="mt-1 size-4 accent-(--md-primary)" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{t(`settingsPage.ai.assign.option_${option}`)}</span>
                <span className="block text-xs text-muted-foreground">
                  {current ? t("settingsPage.ai.assign.current", { model: modelLabel(state.models, current.model) }) : t("settingsPage.ai.assign.currentNone")}
                </span>
              </span>
            </label>
          )
        })}
      </fieldset>
      <div aria-live="polite" className="space-y-2 text-sm">
        {choice === "unavailable" && <p className="rounded-md border border-border p-3">{t("settingsPage.ai.assign.noOcrModel")}</p>}
        {feature === "ocr" && choice === "no_vision" && (
          <p className="rounded-md border border-(--md-primary) p-3">{t("settingsPage.ai.assign.ocrNo")}</p>
        )}
        {feature === "ocr" && choice === "needs_test" && (
          <div className="space-y-2 rounded-md border border-(--md-primary) p-3">
            <p>{t("settingsPage.ai.assign.ocrUnknown")}</p>
            <Button type="button" variant="outlined" size="sm" onClick={runProbe} disabled={pending}>
              {probe.isPending && <LoaderCircle className="animate-spin" aria-hidden="true" />}
              {probe.isPending ? t("settingsPage.ai.assign.testing") : t("settingsPage.ai.assign.test")}
            </Button>
            <p className="text-xs text-muted-foreground">{t("settingsPage.ai.assign.testHint")}</p>
          </div>
        )}
        {probeState && <p className="rounded-md border border-border p-3">{t(probeState === "yes" ? "settingsPage.ai.assign.testYes" : "settingsPage.ai.assign.testNo")}</p>}
        {errorCode && <p role="alert" className="rounded-md border border-destructive/40 p-3 text-destructive">{t(errorTextKey(errorCode))}</p>}
      </div>
      <DialogFooter className="gap-2">
        <Button variant="text" onClick={onClose}>{t("settingsPage.ai.assign.cancel")}</Button>
        {feature === "ocr" && choice === "needs_test" && (
          <Button variant="outlined" onClick={() => submit(true)} disabled={pending}>{t("settingsPage.ai.assign.chatInstead")}</Button>
        )}
        <Button variant="tonal" onClick={() => submit(false)} disabled={!canConfirm(feature, choice, pending)}>
          {assign.isPending && <LoaderCircle className="animate-spin" aria-hidden="true" />}
          {t("settingsPage.ai.assign.confirm")}
        </Button>
      </DialogFooter>
    </>
  )
}
