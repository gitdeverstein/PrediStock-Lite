import api from "@/lib/api-client";
import { toast } from "sonner";
import { useEffect, useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { LoaderCircle } from "lucide-react"
import { useSettings } from "@/hooks/useSettings"
import { useQueryClient } from "@tanstack/react-query"
import { SYSTEM_SETTINGS_KEY, type SystemSettings } from "@/hooks/useSystemSettings"
import { ACCENT_COLORS } from "@/lib/settings-store"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { OperationsHeading } from "@/components/operations/OperationsUI"
import { ThemeToggle } from "@/components/ui/theme-toggle"
import { BackupCard } from "@/components/settings/BackupCard"
import { FullImportCard } from "@/components/settings/FullImportCard"
import { LlmSettings } from "@/components/settings/LlmSettings"
import { ADMIN_ROLE } from "@/components/RequireAdmin"
import { useAuth } from "@/contexts/auth-context"

/** Each language is named in itself, so it can be found whatever the current language. */
const LANGUAGES = [{ code: "fr", name: "Français" }, { code: "en", name: "English" }] as const

export default function Settings() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const id = useId()
  const { settings, updateSettings } = useSettings()

  const [systemName, setSystemName] = useState("")
  const [companyName, setCompanyName] = useState("")
  const [themeColor, setThemeColor] = useState(settings.themeColor || "teal")
  const [generalLoaded, setGeneralLoaded] = useState(false)
  const [generalError, setGeneralError] = useState(false)
  const [savingGeneral, setSavingGeneral] = useState(false)

  const saveAppearance = () => {
    if (updateSettings({ themeColor })) {
      toast.success(t("settingsPage.appearance.saved"))
    } else {
      toast.warning(t("settingsPage.appearance.sessionOnly"))
    }
  }

  useEffect(() => {
    let active = true
    void api.get<{ company_name: string; system_name: string }>('/core/settings/')
      .then(({ data }) => {
        if (!active) return
        setCompanyName(data.company_name)
        setSystemName(data.system_name)
        setGeneralLoaded(true)
      })
      .catch(() => { if (active) setGeneralError(true) })
    return () => { active = false }
  }, [])

  const handleSaveGeneral = async () => {
    if (!generalLoaded || savingGeneral) return
    setSavingGeneral(true)
    try {
      const { data } = await api.patch<SystemSettings>(
        '/core/settings/', { company_name: companyName, system_name: systemName }
      )
      setCompanyName(data.company_name)
      setSystemName(data.system_name)
      // Le menu latéral lit ces valeurs : il se met à jour sans rechargement.
      queryClient.setQueryData(SYSTEM_SETTINGS_KEY, data)
      toast.success(t("settingsPage.general.saved"))
    } catch {
      toast.error(t("settingsPage.general.denied"))
    } finally {
      setSavingGeneral(false)
    }
  }

  const generalDisabled = !generalLoaded || savingGeneral

  return (
    <div className="ops-page">
      <OperationsHeading title={t("settingsPage.title")} description={t("settingsPage.description")} />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("settingsPage.general.title")}</CardTitle>
            <CardDescription>{t("settingsPage.general.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="space-y-5" noValidate aria-busy={!generalLoaded && !generalError}
              onSubmit={e => { e.preventDefault(); void handleSaveGeneral() }}>
              {generalError ? (
                <p role="alert" className="rounded-(--md-radius-md) bg-(--md-error-container) px-4 py-3 text-sm text-(--md-on-error-container)">
                  {t("settingsPage.general.loadError")}
                </p>
              ) : !generalLoaded && (
                <p role="status" className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />{t("settingsPage.general.loading")}
                </p>
              )}
              <div className="space-y-2">
                <Label htmlFor={`${id}-company`}>{t("settingsPage.general.company")}</Label>
                <Input id={`${id}-company`} value={companyName} disabled={generalDisabled} autoComplete="organization"
                  onChange={e => setCompanyName(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${id}-system`}>{t("settingsPage.general.system")}</Label>
                <Input id={`${id}-system`} value={systemName} disabled={generalDisabled} autoComplete="off"
                  onChange={e => setSystemName(e.target.value)} />
              </div>
              <div className="flex justify-end">
                <Button type="submit" disabled={generalDisabled}>
                  {savingGeneral && <LoaderCircle className="animate-spin" aria-hidden="true" />}
                  {savingGeneral ? t("settingsPage.general.saving") : t("settingsPage.general.save")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("settingsPage.appearance.title")}</CardTitle>
            <CardDescription>{t("settingsPage.appearance.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="mb-6 space-y-2">
              <p className="text-sm font-medium" aria-hidden="true">{t("ui.theme.label")}</p>
              <ThemeToggle />
              <p className="text-xs text-muted-foreground">{t("settingsPage.appearance.themeHint")}</p>
            </div>
            <fieldset className="mb-6 space-y-2">
              <legend className="mb-2 text-sm font-medium">{t("settingsPage.language.label")}</legend>
              <div className="flex flex-wrap gap-2">
                {LANGUAGES.map(({ code, name }) => (
                  <label key={code} lang={code}
                    className="flex min-h-10 cursor-pointer items-center gap-2 rounded-(--md-radius-md) border px-3 text-sm transition-colors hover:bg-(--md-surface-container-low) has-checked:border-(--md-primary) has-checked:bg-(--md-primary-container) has-checked:text-(--md-on-primary-container)">
                    <input type="radio" name={`${id}-language`} value={code} checked={settings.language === code}
                      onChange={() => updateSettings({ language: code })} className="size-4 accent-(--md-primary)" />
                    {name}
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{t("settingsPage.language.hint")}</p>
            </fieldset>
            <form className="space-y-5" onSubmit={e => { e.preventDefault(); saveAppearance() }}>
              <fieldset className="space-y-2">
                <legend className="mb-2 text-sm font-medium">{t("settingsPage.appearance.accent")}</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {ACCENT_COLORS.map(color => (
                    <label key={color}
                      className="flex cursor-pointer items-center gap-3 rounded-(--md-radius-md) border px-3 py-2.5 text-sm transition-colors hover:bg-(--md-surface-container-low) has-checked:border-(--md-primary) has-checked:bg-(--md-primary-container) has-checked:text-(--md-on-primary-container)">
                      <input type="radio" name={`${id}-accent`} value={color} checked={themeColor === color}
                        onChange={() => setThemeColor(color)} className="size-4 accent-(--md-primary)" />
                      <span className="size-5 shrink-0 rounded-full border border-(--md-outline-variant)"
                        style={{ background: `var(--md-swatch-${color})` }} aria-hidden="true" />
                      {t(`settingsPage.appearance.accents.${color}`)}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="flex justify-end">
                <Button type="submit" variant="tonal" disabled={themeColor === settings.themeColor}>
                  {t("settingsPage.appearance.save")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {user?.role === ADMIN_ROLE && <BackupCard />}
        {user?.role === ADMIN_ROLE && <FullImportCard />}
        {user?.role === ADMIN_ROLE && <LlmSettings />}
      </div>
    </div>
  )
}
