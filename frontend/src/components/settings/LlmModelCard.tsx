import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { LoaderCircle, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"
import { useLlmMutations } from "@/hooks/useLlmConfig"
import { LlmAssignDialog } from "@/components/settings/LlmAssignDialog"
import { LlmAssignmentAlert } from "@/components/settings/LlmAssignmentAlert"
import {
  describeAssignment, errorTextKey, featuresOf, llmErrorCode,
  type AssignmentNotice, type LlmAssignmentResult, type LlmConfigState,
} from "@/lib/llm-config"

/** Liste des modèles détectés (un clic ouvre la boîte d'affectation OCR / Chat) et recours à l'IA dans le chat. */
export function LlmModelCard({ state }: { state: LlmConfigState }) {
  const { t } = useTranslation()
  const id = useId()
  const { assign, refresh, setChat, probe } = useLlmMutations()
  const [target, setTarget] = useState<string | null>(null)
  const [opener, setOpener] = useState<HTMLElement | null>(null)
  const [notice, setNotice] = useState<AssignmentNotice | null>(null)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [askPrivacy, setAskPrivacy] = useState(false)
  const [singleProbe, setSingleProbe] = useState<"yes" | "no" | null>(null)

  const provider = state.providerLabel ?? ""
  const chatModel = state.assignments.chat?.model ?? null
  const busy = refresh.isPending || assign.isPending || probe.isPending
  // Modèle unique : sa ligne est verrouillée, le test se lance donc d'ici plutôt que depuis la boîte d'affectation.
  const untested = state.singleModel && state.models[0]?.visionState === "unknown" ? state.models[0] : null

  const assigned = (result: LlmAssignmentResult | null) => {
    if (!result) return
    const described = describeAssignment(result)
    if (described.kind === "assigned") {
      setNotice(null)
      toast.success(t("settingsPage.ai.assign.assignedToast", { model: described.model }))
    } else setNotice(described)
  }

  const reload = () => {
    setErrorCode(null)
    refresh.mutate(undefined, {
      onSuccess: () => toast.success(t("settingsPage.ai.model.refreshed")),
      onError: error => setErrorCode(llmErrorCode(error)),
    })
  }

  const testSingle = (model: string) => {
    setErrorCode(null)
    probe.mutate(model, {
      onSuccess: outcome => setSingleProbe(outcome.probe?.state ?? null),
      onError: error => setErrorCode(llmErrorCode(error)),
    })
  }

  const useForOcr = (model: string) => {
    setErrorCode(null)
    assign.mutate({ model, feature: "ocr", redirectUnconfirmed: false }, {
      onSuccess: outcome => assigned(outcome.result),
      onError: error => setErrorCode(llmErrorCode(error)),
    })
  }

  const switchChat = (enabled: boolean, acceptPrivacy: boolean) => {
    setErrorCode(null)
    setChat.mutate({ enabled, acceptPrivacy }, {
      onSuccess: () => { setAskPrivacy(false); toast.success(t(enabled ? "settingsPage.ai.chat.enabledToast" : "settingsPage.ai.chat.disabledToast")) },
      onError: error => { setAskPrivacy(false); setErrorCode(llmErrorCode(error)) },
    })
  }

  const onSwitch = (enabled: boolean) => {
    if (enabled && !state.privacyAcceptedAt) setAskPrivacy(true)
    else switchChat(enabled, false)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("settingsPage.ai.model.title")}</CardTitle>
        <CardDescription>{t("settingsPage.ai.assign.listDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-2" aria-describedby={state.singleModel ? `${id}-single` : undefined}>
          <p id={`${id}-legend`} className="text-sm font-medium">{t("settingsPage.ai.model.legend")}</p>
          <ul aria-labelledby={`${id}-legend`} className="space-y-2">
            {state.models.map(model => {
              const features = featuresOf(model.id, state.assignments)
              const source = model.visionState === "unknown" ? null : t(`settingsPage.ai.model.source.${model.visionSource}`)
              return (
                <li key={model.id}>
                  <button type="button" onClick={event => { setOpener(event.currentTarget); setTarget(model.id) }} disabled={state.singleModel || busy}
                    aria-label={t("settingsPage.ai.model.open", { model: model.label })}
                    className="flex w-full cursor-pointer items-start gap-3 rounded-(--md-radius-md) border px-3 py-2.5 text-left text-sm transition-colors hover:bg-(--md-surface-container-low) focus-visible:outline-2 focus-visible:outline-(--md-primary) disabled:cursor-not-allowed disabled:opacity-80">
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="break-all font-medium">{model.label}</span>
                        {features.map(feature => (
                          <span key={feature} className="rounded-full bg-(--md-primary) px-2 py-0.5 text-xs text-(--md-on-primary)">{t(`settingsPage.ai.model.badge.${feature}`)}</span>
                        ))}
                      </span>
                      {model.label !== model.id && <span className="block break-all text-xs text-muted-foreground">{model.id}</span>}
                      <span className="block text-xs text-muted-foreground">
                        {t(`settingsPage.ai.model.vision.${model.visionState}`)}{source ? ` · ${source}` : ""}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
        {state.singleModel && <p id={`${id}-single`} className="text-sm text-muted-foreground">{t("settingsPage.ai.model.single")}</p>}
        {untested && (
          <div className="space-y-2 rounded-md border border-(--md-primary) p-3 text-sm">
            <p>{t("settingsPage.ai.model.singleUntested")}</p>
            <Button type="button" variant="outlined" size="sm" onClick={() => testSingle(untested.id)} disabled={busy}>
              {probe.isPending && <LoaderCircle className="animate-spin" aria-hidden="true" />}
              {probe.isPending ? t("settingsPage.ai.assign.testing") : t("settingsPage.ai.assign.test")}
            </Button>
            <p className="text-xs text-muted-foreground">{t("settingsPage.ai.assign.testHint")}</p>
          </div>
        )}
        <div role="status">
          {singleProbe && state.singleModel && <p className="rounded-md border border-border p-3 text-sm">{t(singleProbe === "yes" ? "settingsPage.ai.model.singleTestYes" : "settingsPage.ai.model.singleTestNo")}</p>}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="text" onClick={reload} disabled={busy}>
            {refresh.isPending ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
            {refresh.isPending ? t("settingsPage.ai.model.refreshing") : t("settingsPage.ai.model.refresh")}
          </Button>
        </div>
        {notice && <LlmAssignmentAlert notice={notice} models={state.models} busy={busy} onUseForOcr={useForOcr} onDismiss={() => setNotice(null)} />}
        <div aria-live="polite">
          {errorCode && <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">{t(errorTextKey(errorCode))}</p>}
        </div>

        <div className="space-y-3 border-t pt-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <label id={`${id}-chat-label`} htmlFor={`${id}-chat`} className="text-sm font-medium">{t("settingsPage.ai.chat.switchLabel")}</label>
              <p className="text-sm text-muted-foreground">{t("settingsPage.ai.chat.description")}</p>
            </div>
            <Switch id={`${id}-chat`} aria-labelledby={`${id}-chat-label`} checked={state.chatEnabled || state.chatForcedByEnv}
              disabled={state.chatForcedByEnv || setChat.isPending || (!chatModel && !state.chatEnabled)}
              onCheckedChange={onSwitch} />
          </div>
          {state.chatForcedByEnv && <p className="text-sm text-muted-foreground">{t("settingsPage.ai.chat.forcedByEnv")}</p>}
          {!chatModel && <p className="text-sm text-muted-foreground">{t("settingsPage.ai.chat.needModel")}</p>}
          {state.chatEnabled && !state.chatActive && chatModel && <p className="text-sm text-muted-foreground">{t("settingsPage.ai.chat.inactive")}</p>}
          <div className="rounded-md border border-border p-3 text-sm">
            <p className="font-medium">{t("settingsPage.ai.chat.privacyTitle")}</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
              <li>{t("settingsPage.ai.chat.privacyChat", { provider })}</li>
              <li>{t("settingsPage.ai.chat.privacyOcr", { provider })}</li>
            </ul>
          </div>
        </div>
      </CardContent>
      {target && <LlmAssignDialog state={state} modelId={target} onClose={() => setTarget(null)} onAssigned={assigned} returnFocusTo={opener} />}
      <Dialog open={askPrivacy} onOpenChange={open => { if (!open) setAskPrivacy(false) }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("settingsPage.ai.chat.dialogTitle")}</DialogTitle>
            <DialogDescription>{t("settingsPage.ai.chat.dialogText", { provider })}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="text" onClick={() => setAskPrivacy(false)}>{t("settingsPage.ai.chat.dialogCancel")}</Button>
            <Button variant="tonal" onClick={() => switchChat(true, true)} disabled={setChat.isPending}>{t("settingsPage.ai.chat.dialogConfirm")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
