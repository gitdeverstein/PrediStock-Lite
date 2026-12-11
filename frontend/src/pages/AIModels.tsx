import { useEffect, useState, type ReactNode } from "react"
import { Link } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { Brain, CalendarClock, CircleHelp, Eye, Info, Package, PackageX, ShieldAlert, ShieldCheck, Timer } from "lucide-react"
import "@/operations.css"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { OperationsHeading, OperationsMetric } from "@/components/operations/OperationsUI"
import { formatDate, formatDateTime, formatNumber } from "@/components/achat-vente/format"
import { useToast } from "@/components/ui/use-toast"
import { runForecast } from "@/services/jobService"
import { useModelsOverview } from "@/hooks/useModelsOverview"
import {
  attemptRunning, classifyTrainingError, lastAttemptFailed, levelTone, queuedTooLong,
  type ModelsOverview, type OverviewAlgorithm, type OverviewRun, type ReliabilityLevel,
} from "@/lib/models-overview"

const fixed = (n: number, digits: number) => formatNumber(n, { minimumFractionDigits: digits, maximumFractionDigits: digits })
const percent = (ratio: number) => `${fixed(ratio * 100, 0)} %`
const TH = "h-10 px-3 text-left align-middle text-xs font-medium text-muted-foreground whitespace-nowrap"
const TD = "px-3 py-3 align-middle"
const LEVEL_ICON: Record<ReliabilityLevel, ReactNode> = {
  reliable: <ShieldCheck aria-hidden="true" className="size-6" />,
  watch: <Eye aria-hidden="true" className="size-6" />,
  unreliable: <ShieldAlert aria-hidden="true" className="size-6" />,
  indicative: <Info aria-hidden="true" className="size-6" />,
  unavailable: <CircleHelp aria-hidden="true" className="size-6" />,
}

interface TrainingState { status: string | null; progress: number; startedAt: number }

function Facts({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="divide-y divide-border text-sm">
      {items.map(item => (
        <div key={item.label} className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-muted-foreground">{item.label}</dt>
          <dd className="min-w-0 text-right font-medium break-words">{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function TrainingBanner({ training, now }: { training: TrainingState; now: number }) {
  const { t } = useTranslation()
  const queued = training.status === "QUEUED" || training.status === null
  const stuck = queuedTooLong(training.status, training.startedAt, now)
  return (
    <div role="status" className="ops-surface space-y-2 p-4">
      <p className="text-sm font-medium">{queued ? t("aiModels.progress.queued") : t("aiModels.progress.running")}</p>
      <div role="progressbar" aria-label={t("aiModels.progress.label")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={training.progress}
        className="h-2 overflow-hidden rounded-full bg-(--md-surface-container-high)">
        <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.min(100, Math.max(training.progress, 3))}%` }} />
      </div>
      <p className="text-xs text-muted-foreground">{t("aiModels.progress.percent", { value: fixed(training.progress, 0) })}</p>
      {stuck && <p className="text-sm text-(--md-on-warning-container)">{t("aiModels.progress.workerHint")}</p>}
    </div>
  )
}

function Verdict({ overview, run }: { overview: ModelsOverview; run: OverviewRun }) {
  const { t } = useTranslation()
  const reliability = overview.reliability
  if (!reliability) return null
  const { level, wape, naiveWape } = reliability
  const lines: string[] = []
  if (wape !== null && reliability.reason === "not_better_than_naive" && naiveWape !== null) {
    lines.push(t("aiModels.verdict.notBetter", { percent: percent(wape), naive: percent(naiveWape) }))
  } else if (wape !== null) {
    lines.push(t("aiModels.verdict.error", { units: fixed(reliability.errorPerProductDay ?? 0, 1), percent: percent(wape) }))
    if (naiveWape !== null) lines.push(t("aiModels.verdict.naive", { percent: percent(naiveWape) }))
  }
  if (level === "indicative") lines.push(t("aiModels.verdict.lowVolume", { sales: fixed(reliability.windowSales, 0) }))
  if (level === "unavailable") lines.push(t("aiModels.verdict.noSales"))
  const when = run.completedAt ?? run.createdAt
  return (
    <section aria-labelledby="models-verdict" className="ops-surface space-y-3 p-5">
      <h2 id="models-verdict" className="ops-section-title">{t("aiModels.verdict.title")}</h2>
      <p className="flex items-center gap-3 text-2xl font-semibold tracking-tight" data-level={level}>
        <span className="ops-pill inline-flex size-10 items-center justify-center !p-0" data-tone={levelTone(level)}>{LEVEL_ICON[level]}</span>
        {t(`aiModels.verdict.levels.${level}`)}
      </p>
      {lines.map(line => <p key={line} className="text-sm">{line}</p>)}
      <p className="text-sm text-muted-foreground">
        {t("aiModels.meta.coverage", { evaluated: run.productsEvaluated, total: run.productsTotal })}
        {run.evaluationDays && run.evaluationStart && run.evaluationEnd
          ? ` · ${t("aiModels.meta.window", { days: run.evaluationDays, start: formatDate(run.evaluationStart), end: formatDate(run.evaluationEnd) })}`
          : ""}
        {` · ${t("aiModels.meta.calculated", { date: formatDateTime(when) })}`}
      </p>
      <details className="text-sm">
        <summary className="cursor-pointer font-medium text-primary">{t("aiModels.help.title")}</summary>
        <div className="mt-2 space-y-2 text-muted-foreground">
          <p>{t("aiModels.help.error")}</p>
          <p>{t("aiModels.help.naive")}</p>
          <p>{t("aiModels.help.thresholds", { reliable: fixed(overview.thresholds.reliableMax * 100, 0), watch: fixed(overview.thresholds.watchMax * 100, 0) })}</p>
        </div>
      </details>
    </section>
  )
}

function Comparison({ algorithms }: { algorithms: OverviewAlgorithm[] }) {
  const { t } = useTranslation()
  const bestCount = algorithms.filter(item => item.isBest).length
  return (
    <section aria-labelledby="models-comparison" className="ops-surface">
      <div className="flex flex-wrap items-start justify-between gap-3 p-4">
        <div>
          <h2 id="models-comparison" className="ops-section-title">{t("aiModels.comparison.title")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("aiModels.comparison.description")}</p>
        </div>
        <Button asChild variant="outline" size="sm"><Link to="/forecasting">{t("aiModels.comparison.forecastLink")}</Link></Button>
      </div>
      <div className="ops-ledger-scroller">
        <table className="w-full text-sm" style={{ minWidth: 0 }}>
          <caption className="sr-only">{t("aiModels.comparison.table")}</caption>
          <thead className="bg-(--md-surface-container-low)">
            <tr>
              <th scope="col" className={TH}>{t("aiModels.comparison.columns.name")}</th>
              <th scope="col" className={`${TH} text-right`}>{t("aiModels.comparison.columns.error")}</th>
              <th scope="col" className={`${TH} text-right`}>{t("aiModels.comparison.columns.chosen")}</th>
            </tr>
          </thead>
          <tbody>
            {algorithms.map(item => (
              <tr key={item.name} className="border-t border-border">
                <td className={`${TD} font-medium`}>
                  <span className="mr-2">{item.name}</span>
                  {item.isBest && <span className="ops-pill" data-tone={bestCount > 1 ? "neutral" : "success"}>{bestCount > 1 ? t("aiModels.comparison.tied") : t("aiModels.comparison.best")}</span>}
                </td>
                <td className={`${TD} text-right tabular-nums whitespace-nowrap`}>{item.wape !== null ? percent(item.wape) : "—"}</td>
                <td className={`${TD} text-right tabular-nums whitespace-nowrap`}>
                  {item.chosenCount > 0 ? t("aiModels.comparison.chosenCount", { count: item.chosenCount }) : t("aiModels.comparison.none")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function MissingProducts({ run }: { run: OverviewRun }) {
  const { t } = useTranslation()
  if (run.productsFailed === 0) return null
  const more = Math.max(0, run.productsFailed - run.failures.length)
  return (
    <section aria-labelledby="models-missing" className="ops-surface space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="models-missing" className="ops-section-title">{t("aiModels.missing.title")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("aiModels.missing.description")}</p>
        </div>
        <Button asChild variant="outline" size="sm"><Link to="/products">{t("aiModels.missing.productsLink")}</Link></Button>
      </div>
      <ul className="divide-y divide-border text-sm">
        {run.failures.map(item => (
          <li key={item.productId ?? item.name} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
            <span className="font-medium break-words">{item.name || `#${item.productId ?? "?"}`}</span>
            <span className="text-muted-foreground">{t(`aiModels.missing.reasons.${item.reason}`)}</span>
          </li>
        ))}
      </ul>
      {more > 0 && <p className="text-sm text-muted-foreground">{t("aiModels.missing.more", { count: more })}</p>}
    </section>
  )
}

function TechnicalDetails({ overview, run }: { overview: ModelsOverview; run: OverviewRun }) {
  const { t } = useTranslation()
  return (
    <details className="ops-surface group">
      <summary className="cursor-pointer p-4 ops-section-title">{t("aiModels.details.title")}</summary>
      <div className="space-y-4 border-t border-border p-4">
        <div className="ops-ledger-scroller">
          <table className="w-full text-sm">
            <caption className="sr-only">{t("aiModels.details.table")}</caption>
            <thead className="bg-(--md-surface-container-low)">
              <tr>
                <th scope="col" className={TH}>{t("aiModels.details.columns.name")}</th>
                <th scope="col" className={`${TH} text-right`}>{t("aiModels.details.columns.mae")}</th>
                <th scope="col" className={`${TH} text-right`}>{t("aiModels.details.columns.rmse")}</th>
                <th scope="col" className={`${TH} text-right`}>{t("aiModels.details.columns.mape")}</th>
                <th scope="col" className={`${TH} text-right`}>{t("aiModels.details.columns.score")}</th>
              </tr>
            </thead>
            <tbody>
              {overview.algorithms.map(item => (
                <tr key={item.name} className="border-t border-border">
                  <td className={`${TD} font-medium`}>{item.name}</td>
                  <td className={`${TD} text-right tabular-nums`}>{fixed(item.mae, 4)}</td>
                  <td className={`${TD} text-right tabular-nums`}>{fixed(item.rmse, 4)}</td>
                  <td className={`${TD} text-right tabular-nums whitespace-nowrap`}>{fixed(item.mape, 2)} %</td>
                  <td className={`${TD} text-right tabular-nums`}>{fixed(item.score, 4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Facts items={[
          { label: t("aiModels.details.status"), value: t(`aiModels.details.states.${run.status === "PARTIAL" ? "PARTIAL" : "DONE"}`) },
          { label: t("aiModels.details.run"), value: <span className="font-mono text-xs break-all">{run.id}</span> },
        ]} />
        <p className="text-sm text-muted-foreground">{t("aiModels.details.caveat")}</p>
        <p className="text-sm text-muted-foreground">{t("aiModels.details.scoreNote")}</p>
      </div>
    </details>
  )
}

export default function AIModels() {
  const { t } = useTranslation()
  const toast = useToast()
  const { state, reload } = useModelsOverview()
  const [training, setTraining] = useState<TrainingState | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [announcement, setAnnouncement] = useState("")

  useEffect(() => {
    if (!training) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [training !== null]) // eslint-disable-line react-hooks/exhaustive-deps

  const notify = (title: string, description: string, destructive: boolean) => {
    setAnnouncement(`${title}. ${description}`)
    toast.toast({ title, description, variant: destructive ? "destructive" : "default" })
  }

  const startTraining = async () => {
    if (training) return
    const startedAt = Date.now()
    setNow(startedAt)
    setTraining({ status: null, progress: 0, startedAt })
    setAnnouncement(t("aiModels.progress.running"))
    try {
      await runForecast(job => setTraining({ status: job.status, progress: job.progress, startedAt }))
      await reload()
      notify(t("aiModels.outcome.successTitle"), t("aiModels.outcome.success"), false)
    } catch (error) {
      const outcome = classifyTrainingError(error)
      const fresh = await reload() // un calcul partiel a déjà enregistré ses résultats ; un échec change le statut de la dernière tentative
      if (outcome.kind === "partial") {
        const run = fresh?.run
        notify(t("aiModels.outcome.partialTitle"),
          run ? t("aiModels.outcome.partial", { evaluated: run.productsEvaluated, total: run.productsTotal }) : t("aiModels.outcome.generic"), false)
      } else if (outcome.kind === "failed") {
        notify(t("aiModels.outcome.failedTitle"),
          outcome.reason ? t("aiModels.outcome.failed", { reason: outcome.reason }) : t("aiModels.outcome.failedNoReason"), true)
      } else if (outcome.kind === "throttled") {
        notify(t("aiModels.outcome.throttledTitle"), t("aiModels.outcome.throttled"), true)
      } else {
        notify(t("aiModels.outcome.errorTitle"), t("aiModels.outcome.generic"), true)
      }
    } finally {
      setTraining(null)
    }
  }

  const data = state.data
  const busy = training !== null
  const run = data?.run ?? null

  let content: ReactNode
  if (state.status === "error") {
    content = (
      <Alert variant="destructive">
        <AlertTitle>{t("aiModels.error.title")}</AlertTitle>
        <AlertDescription className="space-y-3">
          <p>{t("aiModels.error.description")}</p>
          <Button variant="outline" size="sm" onClick={() => void reload()}>{t("aiModels.error.retry")}</Button>
        </AlertDescription>
      </Alert>
    )
  } else if (!data) {
    content = (
      <div className="space-y-4" role="status">
        <p className="sr-only">{t("aiModels.loading")}</p>
        <Skeleton className="h-40 w-full" /><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" />
      </div>
    )
  } else {
    content = (
      <>
        {lastAttemptFailed(data) && data.lastAttempt && (
          <Alert variant="destructive"><AlertDescription>
            {t(run ? "aiModels.attempt.failed" : "aiModels.attempt.failedNoRun", { date: formatDateTime(data.lastAttempt.completedAt ?? data.lastAttempt.createdAt) })}
          </AlertDescription></Alert>
        )}
        {attemptRunning(data) && data.lastAttempt && !busy && (
          <Alert><AlertDescription>{t("aiModels.attempt.running", { date: formatDateTime(data.lastAttempt.createdAt) })}</AlertDescription></Alert>
        )}
        {!run ? (
          <section aria-labelledby="models-empty" className="ops-surface space-y-2 p-6 text-center">
            <h2 id="models-empty" className="ops-section-title">{t("aiModels.empty.title")}</h2>
            <p className="mx-auto max-w-xl text-sm text-muted-foreground">{t("aiModels.empty.description")}</p>
            <p className="text-sm text-muted-foreground">{t("aiModels.empty.hint")}</p>
          </section>
        ) : (
          <>
            <Verdict overview={data} run={run} />
            <div className="ops-grid" role="group" aria-label={t("aiModels.metrics.label")}>
              <OperationsMetric label={t("aiModels.metrics.evaluated")} value={`${run.productsEvaluated} / ${run.productsTotal}`} icon={<Package />} />
              <OperationsMetric label={t("aiModels.metrics.missing")} value={run.productsFailed} icon={<PackageX />} />
              <OperationsMetric label={t("aiModels.metrics.horizon")} value={run.horizon ? t("aiModels.metrics.days", { count: run.horizon }) : "—"} icon={<CalendarClock />} />
              <OperationsMetric label={t("aiModels.metrics.duration")}
                value={run.durationSeconds && run.durationSeconds > 0 ? t("aiModels.metrics.seconds", { value: fixed(run.durationSeconds, 1) }) : "—"} icon={<Timer />} />
            </div>
            <Comparison algorithms={data.algorithms} />
            <MissingProducts run={run} />
            <TechnicalDetails overview={data} run={run} />
          </>
        )}
      </>
    )
  }

  return (
    <div className="ops-page space-y-6" aria-busy={busy || state.status === "loading" ? true : undefined}>
      <OperationsHeading
        title={t("aiModels.title")}
        description={t("aiModels.description")}
        actions={
          <Button onClick={() => void startTraining()} disabled={busy} aria-busy={busy ? true : undefined}>
            <Brain aria-hidden="true" />
            {busy ? t("aiModels.training") : t("aiModels.train")}
          </Button>
        }
      />
      <p role="status" className="sr-only">{announcement}</p>
      {training && <TrainingBanner training={training} now={now} />}
      {content}
    </div>
  )
}
