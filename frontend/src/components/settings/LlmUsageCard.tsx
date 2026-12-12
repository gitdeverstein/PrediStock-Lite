import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { LineChart } from "@/components/charts/LineChart"
import { formatDateTime, formatNumber } from "@/components/achat-vente/format"
import { useLlmUsage } from "@/hooks/useLlmConfig"
import { errorRate, rateLimitRows, totalTokens, type LlmConfigState, type LlmUsagePeriod } from "@/lib/llm-config"

const PERIODS: LlmUsagePeriod[] = ["7d", "30d"]
const TABLE_REGION = "max-w-full overflow-x-auto rounded-md border focus-visible:outline-2 focus-visible:outline-(--md-primary)"

/** Consommation mesurée par PrediStock (par modèle et par fonction) et derniers quotas annoncés par le fournisseur. */
export function LlmUsageCard({ state }: { state: LlmConfigState }) {
  const { t } = useTranslation()
  const id = useId()
  const [period, setPeriod] = useState<LlmUsagePeriod>("7d")
  const usage = useLlmUsage(period)
  const data = usage.data
  const rows = rateLimitRows(state.rateLimits.values)
  const feature = (name: string) => (name === "chat" || name === "ocr" || name === "probe" ? t(`settingsPage.ai.usage.features.${name}`) : name)
  const chartData = (data?.byDay ?? []).map(day => ({ day: day.day.slice(5), tokens: day.tokens }))

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("settingsPage.ai.usage.title")}</CardTitle>
        <CardDescription>{t("settingsPage.ai.usage.notice")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <fieldset className="flex flex-wrap items-center gap-2">
          <legend className="sr-only">{t("settingsPage.ai.usage.period")}</legend>
          {PERIODS.map(value => (
            <label key={value} className="cursor-pointer rounded-full border px-4 py-1.5 text-sm has-checked:border-(--md-primary) has-checked:bg-(--md-primary-container) has-checked:text-(--md-on-primary-container) has-focus-visible:outline-2 has-focus-visible:outline-(--md-primary)">
              <input type="radio" name={`${id}-period`} value={value} checked={period === value} onChange={() => setPeriod(value)} className="sr-only" />
              {t(`settingsPage.ai.usage.period_${value}`)}
            </label>
          ))}
        </fieldset>

        {usage.isPending ? (
          <p role="status" className="text-sm text-muted-foreground">{t("settingsPage.ai.usage.loading")}</p>
        ) : usage.isError || !data ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 p-3 text-sm text-destructive">
            <span>{t("settingsPage.ai.usage.loadError")}</span>
            <Button type="button" variant="outlined" size="sm" onClick={() => { void usage.refetch() }}>{t("settingsPage.ai.retry")}</Button>
          </div>
        ) : data.totals.requests === 0 ? (
          <p role="status" className="text-sm text-muted-foreground">{t("settingsPage.ai.usage.empty")}</p>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              {[
                [t("settingsPage.ai.usage.requests"), formatNumber(data.totals.requests)],
                [t("settingsPage.ai.usage.tokensIn"), formatNumber(data.totals.inputTokens)],
                [t("settingsPage.ai.usage.tokensOut"), formatNumber(data.totals.outputTokens)],
                [t("settingsPage.ai.usage.errors"), `${formatNumber(data.totals.errors)} (${errorRate(data.totals)} %)`],
                [t("settingsPage.ai.usage.latency"), data.totals.avgLatencyMs == null ? "—" : `${formatNumber(data.totals.avgLatencyMs)} ms`],
                [t("settingsPage.ai.usage.lastUse"), formatDateTime(data.totals.lastUsedAt)],
              ].map(([label, value]) => (
                <div key={label} className="rounded-md border p-3">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="mt-1 text-base font-semibold">{value}</dd>
                </div>
              ))}
            </dl>

            <div className="space-y-2">
              <h4 className="text-sm font-medium">{t("settingsPage.ai.usage.byModel")}</h4>
              <div className={TABLE_REGION} role="region" tabIndex={0} aria-label={t("settingsPage.ai.usage.byModel")}>
                <table className="w-full text-sm">
                  <thead className="bg-(--md-surface-container) text-left">
                    <tr>
                      <th scope="col" className="px-3 py-2">{t("settingsPage.ai.usage.columns.model")}</th>
                      <th scope="col" className="px-3 py-2 text-right">{t("settingsPage.ai.usage.columns.requests")}</th>
                      <th scope="col" className="px-3 py-2 text-right">{t("settingsPage.ai.usage.columns.tokensIn")}</th>
                      <th scope="col" className="px-3 py-2 text-right">{t("settingsPage.ai.usage.columns.tokensOut")}</th>
                      <th scope="col" className="px-3 py-2 text-right">{t("settingsPage.ai.usage.columns.errors")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.byModel.map(row => (
                      <tr key={`${row.provider}/${row.model}`}>
                        <th scope="row" className="px-3 py-2 text-left font-medium"><span className="break-all">{row.model}</span> <span className="text-xs font-normal text-muted-foreground">{row.provider}</span></th>
                        <td className="px-3 py-2 text-right">{formatNumber(row.requests)}</td>
                        <td className="px-3 py-2 text-right">{formatNumber(row.inputTokens)}</td>
                        <td className="px-3 py-2 text-right">{formatNumber(row.outputTokens)}</td>
                        <td className="px-3 py-2 text-right">{formatNumber(row.errors)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-sm font-medium">{t("settingsPage.ai.usage.byFeature")}</h4>
              <ul className="divide-y rounded-md border text-sm">
                {data.byFeature.map(row => (
                  <li key={row.feature} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                    <span className="font-medium">{feature(row.feature)}</span>
                    <span className="text-muted-foreground">{t("settingsPage.ai.usage.featureLine", { requests: formatNumber(row.requests), tokens: formatNumber(totalTokens(row)) })}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <h4 className="text-sm font-medium">{t("settingsPage.ai.usage.byDay")}</h4>
              <div role="img" aria-label={t("settingsPage.ai.usage.chartLabel", { days: data.periodDays, tokens: formatNumber(totalTokens(data.totals)) })}>
                <LineChart data={chartData} xAxisKey="day" height={220} lines={[{ key: "tokens", name: t("settingsPage.ai.usage.chartSeries"), color: "var(--md-primary)" }]} />
              </div>
              <details className="text-sm">
                <summary className="cursor-pointer text-(--md-primary)">{t("settingsPage.ai.usage.chartData")}</summary>
                <ul className="mt-2 divide-y rounded-md border">
                  {data.byDay.map(day => (
                    <li key={day.day} className="flex justify-between gap-2 px-3 py-1.5">
                      <span>{day.day}</span>
                      <span className="text-muted-foreground">{t("settingsPage.ai.usage.featureLine", { requests: formatNumber(day.requests), tokens: formatNumber(day.tokens) })}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          </>
        )}

        <div className="space-y-2 border-t pt-4">
          <h4 className="text-sm font-medium">{t("settingsPage.ai.quotas.title")}</h4>
          <p className="text-sm text-muted-foreground">{t("settingsPage.ai.quotas.description")}</p>
          {!state.rateLimits.supported ? (
            <p className="text-sm">{t("settingsPage.ai.quotas.unsupported", { provider: state.providerLabel ?? "" })}</p>
          ) : rows.length === 0 ? (
            <p className="text-sm">{t("settingsPage.ai.quotas.empty")}</p>
          ) : (
            <>
              <dl className="divide-y rounded-md border text-sm">
                {rows.map(row => (
                  <div key={row.name} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                    <dt className="text-muted-foreground">
                      {t(`settingsPage.ai.quotas.kinds.${row.kind}`)}{row.field && ` · ${t(`settingsPage.ai.quotas.fields.${row.field}`)}`}
                    </dt>
                    <dd className="break-all font-medium">{row.value}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-xs text-muted-foreground">{t("settingsPage.ai.quotas.at", { date: formatDateTime(state.rateLimits.at) })}</p>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
