import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import { useLocation } from "react-router-dom"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useLlmConfig } from "@/hooks/useLlmConfig"
import { AI_SETTINGS_ANCHOR } from "@/lib/llm-config"
import { LlmAssignmentSummary } from "@/components/settings/LlmAssignmentSummary"
import { LlmKeyCard } from "@/components/settings/LlmKeyCard"
import { LlmModelCard } from "@/components/settings/LlmModelCard"
import { LlmUsageCard } from "@/components/settings/LlmUsageCard"

export const AI_USAGE_ANCHOR = "ai-usage"

/** Section « Intelligence artificielle » de Paramètres, réservée à l'administrateur. */
export function LlmSettings() {
  const { t } = useTranslation()
  const { hash } = useLocation()
  const config = useLlmConfig()
  const section = useRef<HTMLElement>(null)
  const ready = config.isSuccess

  useEffect(() => {
    if (ready && hash === `#${AI_SETTINGS_ANCHOR}`) section.current?.scrollIntoView({ block: "start" })
  }, [ready, hash])

  return (
    <section id={AI_SETTINGS_ANCHOR} ref={section} aria-labelledby={`${AI_SETTINGS_ANCHOR}-title`} className="min-w-0 scroll-mt-20 space-y-6 lg:col-span-2">
      <div>
        <h2 id={`${AI_SETTINGS_ANCHOR}-title`} className="text-xl font-semibold">{t("settingsPage.ai.title")}</h2>
        <p className="text-sm text-muted-foreground">{t("settingsPage.ai.description")}</p>
      </div>
      {config.isPending ? (
        <div aria-busy="true" className="space-y-3">
          <p role="status" className="text-sm text-muted-foreground">{t("settingsPage.ai.loading")}</p>
          <Skeleton className="h-40 w-full" />
        </div>
      ) : config.isError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 p-4 text-sm text-destructive">
          <span>{t("settingsPage.ai.loadError")}</span>
          <Button type="button" variant="outlined" size="sm" onClick={() => { void config.refetch() }}>{t("settingsPage.ai.retry")}</Button>
        </div>
      ) : (
        <>
          {config.data.configured && <LlmAssignmentSummary state={config.data} usageAnchor={AI_USAGE_ANCHOR} />}
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
            <LlmKeyCard state={config.data} />
            {config.data.configured && <LlmModelCard state={config.data} />}
          </div>
          {config.data.configured && (
            <div id={AI_USAGE_ANCHOR} className="scroll-mt-20">
              <LlmUsageCard state={config.data} />
            </div>
          )}
        </>
      )}
    </section>
  )
}
