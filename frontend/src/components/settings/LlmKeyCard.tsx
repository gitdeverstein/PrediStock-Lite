import { useId, useState, type FormEvent } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { KeyRound, LoaderCircle, ShieldAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { formatDateTime } from "@/components/achat-vente/format"
import { useLlmMutations } from "@/hooks/useLlmConfig"
import { canSubmitKey, errorTextKey, llmErrorCode, suggestProvider, type LlmConfigState } from "@/lib/llm-config"

/** Saisie, remplacement et suppression de la clé API. La clé reste côté serveur : le champ est vidé dès l'envoi. */
export function LlmKeyCard({ state }: { state: LlmConfigState }) {
  const { t } = useTranslation()
  const id = useId()
  const { saveKey, removeKey } = useLlmMutations()
  const [chosenProvider, setChosenProvider] = useState("")
  const [apiKey, setApiKey] = useState("")
  const [replacing, setReplacing] = useState(false)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)

  const suggestion = suggestProvider(apiKey.trim(), state.providerHints)
  const provider = chosenProvider || suggestion || ""
  const suggestedLabel = state.providers.find(item => item.id === suggestion)?.label
  const showForm = !state.configured || replacing

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!canSubmitKey(provider, apiKey, saveKey.isPending)) return
    const key = apiKey
    setApiKey("") // la valeur ne reste pas dans le champ, qu'elle soit acceptée ou refusée
    setErrorCode(null)
    saveKey.mutate({ provider, apiKey: key }, {
      onSuccess: next => {
        setReplacing(false)
        setChosenProvider("")
        toast.success(t("settingsPage.ai.key.saved", { count: next.models.length }))
      },
      onError: error => setErrorCode(llmErrorCode(error)),
    })
  }

  const remove = () => {
    removeKey.mutate(undefined, {
      onSuccess: () => { setConfirmRemove(false); setReplacing(false); toast.success(t("settingsPage.ai.key.removed")) },
      onError: error => { setConfirmRemove(false); setErrorCode(llmErrorCode(error)) },
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("settingsPage.ai.key.title")}</CardTitle>
        <CardDescription>{t("settingsPage.ai.key.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!state.encryptionAvailable && (
          <p role="alert" className="flex gap-2 rounded-md border border-destructive/40 p-3 text-sm">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            <span>{t("settingsPage.ai.key.encryptionMissing")}</span>
          </p>
        )}
        {state.configured && (
          <dl className="divide-y divide-border text-sm">
            <div className="flex flex-wrap justify-between gap-2 py-2">
              <dt className="text-muted-foreground">{t("settingsPage.ai.key.provider")}</dt>
              <dd className="font-medium">{state.providerLabel}</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2 py-2">
              <dt className="text-muted-foreground">{t("settingsPage.ai.key.savedKey")}</dt>
              <dd className="font-medium"><span aria-hidden="true">{state.keyHint}</span><span className="sr-only">{t("settingsPage.ai.key.endsWith", { hint: state.keyHint?.replace("…", "") })}</span></dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2 py-2">
              <dt className="text-muted-foreground">{t("settingsPage.ai.key.detectedAt")}</dt>
              <dd className="font-medium">{formatDateTime(state.detectedAt)}</dd>
            </div>
          </dl>
        )}
        {showForm && (
          <form onSubmit={submit} className="space-y-4" autoComplete="off" noValidate>
            <div className="space-y-2">
              <Label htmlFor={`${id}-provider`}>{t("settingsPage.ai.key.providerLabel")}</Label>
              <NativeSelect id={`${id}-provider`} value={provider} onChange={event => setChosenProvider(event.target.value)}
                disabled={!state.encryptionAvailable || saveKey.isPending}>
                <option value="">{t("settingsPage.ai.key.providerPlaceholder")}</option>
                {state.providers.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
              </NativeSelect>
              {suggestedLabel && !chosenProvider && (
                <p className="text-sm text-muted-foreground">{t("settingsPage.ai.key.suggestion", { provider: suggestedLabel })}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${id}-key`}>{t("settingsPage.ai.key.keyLabel")}</Label>
              <Input id={`${id}-key`} name="llm-api-key" type="password" autoComplete="off" autoCapitalize="off" autoCorrect="off"
                spellCheck={false} maxLength={400} value={apiKey} onChange={event => setApiKey(event.target.value)}
                disabled={!state.encryptionAvailable || saveKey.isPending} aria-describedby={`${id}-key-help`} />
              <p id={`${id}-key-help`} className="text-sm text-muted-foreground">{t("settingsPage.ai.key.keyHelp")}</p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {replacing && (
                <Button type="button" variant="text" onClick={() => { setReplacing(false); setApiKey(""); setErrorCode(null) }} disabled={saveKey.isPending}>
                  {t("settingsPage.ai.key.cancelReplace")}
                </Button>
              )}
              <Button type="submit" variant="tonal" disabled={!state.encryptionAvailable || !canSubmitKey(provider, apiKey, saveKey.isPending)}>
                {saveKey.isPending ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <KeyRound aria-hidden="true" />}
                {saveKey.isPending ? t("settingsPage.ai.key.verifying") : t("settingsPage.ai.key.verify")}
              </Button>
            </div>
          </form>
        )}
        <div aria-live="polite">
          {errorCode && <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">{t(errorTextKey(errorCode))}</p>}
        </div>
        {state.configured && !replacing && (
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="text" onClick={() => { setReplacing(true); setErrorCode(null) }}>{t("settingsPage.ai.key.replace")}</Button>
            <Button type="button" variant="destructive" onClick={() => setConfirmRemove(true)}>{t("settingsPage.ai.key.remove")}</Button>
          </div>
        )}
      </CardContent>
      <Dialog open={confirmRemove} onOpenChange={open => { if (!open) setConfirmRemove(false) }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("settingsPage.ai.key.removeTitle")}</DialogTitle>
            <DialogDescription>{t("settingsPage.ai.key.removeText")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="text" onClick={() => setConfirmRemove(false)}>{t("settingsPage.ai.key.cancelReplace")}</Button>
            <Button variant="destructive" onClick={remove} disabled={removeKey.isPending}>{t("settingsPage.ai.key.removeConfirm")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
