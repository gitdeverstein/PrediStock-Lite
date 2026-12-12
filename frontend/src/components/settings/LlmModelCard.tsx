import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { LoaderCircle, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"
import { useLlmMutations } from "@/hooks/useLlmConfig"
import { errorTextKey, llmErrorCode, readsImages, type LlmConfigState } from "@/lib/llm-config"

/** Choix du modèle parmi ceux détectés, et recours à l'IA dans le chat. */
export function LlmModelCard({ state }: { state: LlmConfigState }) {
  const { t } = useTranslation()
  const id = useId()
  const { selectModel, refresh, setChat } = useLlmMutations()
  const [draft, setDraft] = useState<string | null>(null)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [askPrivacy, setAskPrivacy] = useState(false)

  const selected = draft ?? state.selectedModel
  const changed = draft !== null && draft !== state.selectedModel
  const provider = state.providerLabel ?? ""
  const busy = selectModel.isPending || refresh.isPending

  const apply = () => {
    if (!changed || draft === null) return
    setErrorCode(null)
    selectModel.mutate(draft, {
      onSuccess: () => { setDraft(null); toast.success(t("settingsPage.ai.model.applied", { model: draft })) },
      onError: error => setErrorCode(llmErrorCode(error)),
    })
  }

  const reload = () => {
    setErrorCode(null)
    refresh.mutate(undefined, {
      onSuccess: () => { setDraft(null); toast.success(t("settingsPage.ai.model.refreshed")) },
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
        <CardDescription>{t("settingsPage.ai.model.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {state.selectionLost && (
          <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">{t("settingsPage.ai.model.lost")}</p>
        )}
        {!state.selectedModel && !state.selectionLost && (
          <p role="status" className="rounded-md border border-border p-3 text-sm">{t("settingsPage.ai.model.none")}</p>
        )}
        <fieldset className="space-y-2" disabled={state.singleModel || busy} aria-describedby={state.singleModel ? `${id}-single` : undefined}>
          <legend className="mb-2 text-sm font-medium">{t("settingsPage.ai.model.legend")}</legend>
          {state.models.map(model => (
            <label key={model.id}
              className="flex cursor-pointer items-start gap-3 rounded-(--md-radius-md) border px-3 py-2.5 text-sm transition-colors hover:bg-(--md-surface-container-low) has-checked:border-(--md-primary) has-checked:bg-(--md-primary-container) has-checked:text-(--md-on-primary-container) has-disabled:cursor-not-allowed">
              <input type="radio" name={`${id}-model`} value={model.id} checked={selected === model.id}
                onChange={() => setDraft(model.id)} className="mt-1 size-4 accent-(--md-primary)" />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="break-all font-medium">{model.label}</span>
                  {model.id === state.selectedModel && (
                    <span className="rounded-full bg-(--md-primary) px-2 py-0.5 text-xs text-(--md-on-primary)">{t("settingsPage.ai.model.active")}</span>
                  )}
                </span>
                {model.label !== model.id && <span className="block break-all text-xs text-muted-foreground">{model.id}</span>}
                <span className="block text-xs text-muted-foreground">
                  {readsImages(model) ? t("settingsPage.ai.model.vision.yes") : model.vision === false ? t("settingsPage.ai.model.vision.no") : t("settingsPage.ai.model.vision.unknown")}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        {state.singleModel && <p id={`${id}-single`} className="text-sm text-muted-foreground">{t("settingsPage.ai.model.single")}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="text" onClick={reload} disabled={busy}>
            {refresh.isPending ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
            {refresh.isPending ? t("settingsPage.ai.model.refreshing") : t("settingsPage.ai.model.refresh")}
          </Button>
          {changed && <Button type="button" variant="text" onClick={() => setDraft(null)} disabled={busy}>{t("settingsPage.ai.model.cancel")}</Button>}
          <Button type="button" variant="tonal" onClick={apply} disabled={!changed || busy}>
            {selectModel.isPending && <LoaderCircle className="animate-spin" aria-hidden="true" />}
            {t("settingsPage.ai.model.apply")}
          </Button>
        </div>
        <div aria-live="polite">
          {errorCode && <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">{t(errorTextKey(errorCode))}</p>}
        </div>

        <div className="space-y-3 border-t pt-4">
          <p className="text-sm font-medium">{t("settingsPage.ai.model.usedBy")}</p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>{t("settingsPage.ai.model.usedByChat")}</li>
            <li>{t("settingsPage.ai.model.usedByOcr")}</li>
          </ul>
        </div>

        <div className="space-y-3 border-t pt-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <label id={`${id}-chat-label`} htmlFor={`${id}-chat`} className="text-sm font-medium">{t("settingsPage.ai.chat.switchLabel")}</label>
              <p className="text-sm text-muted-foreground">{t("settingsPage.ai.chat.description")}</p>
            </div>
            <Switch id={`${id}-chat`} aria-labelledby={`${id}-chat-label`} checked={state.chatEnabled || state.chatForcedByEnv}
              disabled={state.chatForcedByEnv || setChat.isPending || (!state.selectedModel && !state.chatEnabled)}
              onCheckedChange={onSwitch} />
          </div>
          {state.chatForcedByEnv && <p className="text-sm text-muted-foreground">{t("settingsPage.ai.chat.forcedByEnv")}</p>}
          {!state.selectedModel && <p className="text-sm text-muted-foreground">{t("settingsPage.ai.chat.needModel")}</p>}
          {state.chatEnabled && !state.chatActive && state.selectedModel && <p className="text-sm text-muted-foreground">{t("settingsPage.ai.chat.inactive")}</p>}
          <div className="rounded-md border border-border p-3 text-sm">
            <p className="font-medium">{t("settingsPage.ai.chat.privacyTitle")}</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
              <li>{t("settingsPage.ai.chat.privacyChat", { provider })}</li>
              <li>{t("settingsPage.ai.chat.privacyOcr", { provider })}</li>
            </ul>
          </div>
        </div>
      </CardContent>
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
