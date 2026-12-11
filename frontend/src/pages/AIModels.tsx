import { runForecast } from "@/services/jobService";
import { useState, useEffect, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Brain, BarChart3, Timer, TrendingUp } from "lucide-react";
import "@/operations.css"
import { Button } from "@/components/ui/button"
import { OperationsHeading, OperationsMetric } from "@/components/operations/OperationsUI"
import { formatDateTime, formatNumber } from "@/components/achat-vente/format"
const fixed = (n: number, digits: number) => formatNumber(n, { minimumFractionDigits: digits, maximumFractionDigits: digits })
import api from '@/lib/api-client'

import { useToast } from "@/components/ui/use-toast"

const TH = "h-10 px-3 text-left align-middle text-xs font-medium text-muted-foreground whitespace-nowrap"
const TD = "px-3 py-3 align-middle"
const KNOWN_STATES = ["active", "training", "inactive"] as const
const STATE_TONE: Record<string, string> = { active: "success", training: "warning", inactive: "neutral" }

interface ModelMetrics {
  RMSE: number;
  MAE: number;
  MAPE: number;
  score_pondere: number;
}

interface Model {
  name: string;
  type: string;
  status: string;
  metrics: ModelMetrics | null;
  lastTraining: string | null;
  predictions: number[];
  productCount: number;
}

interface ModelPerformance {
  activeModels: number;
  meanScore: number | null;
  run_id: string | null;
  aggregation: string;
  predictionsMade: number;
  trainingTime: number;
}

const scoreTone = (score: number) => score >= .9 ? "success" : score >= .8 ? "warning" : "danger"

function Facts({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="divide-y divide-border text-sm">
      {items.map(item => (
        <div key={item.label} className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-muted-foreground">{item.label}</dt>
          <dd className="min-w-0 text-right font-medium break-all">{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

export default function AIModels() {
  const { t } = useTranslation()
  const toast = useToast()
  const [models, setModels] = useState<Model[]>([])
  const [loading, setLoading] = useState(true)
  const [performance, setPerformance] = useState<ModelPerformance | null>(null)

  const fetchData = async () => {
    try {
      const modelsRes = await api.get('/forecasting/modeles/')
      const items = modelsRes.data?.data ?? modelsRes.data?.results ?? modelsRes.data ?? []
      setModels(Array.isArray(items) ? items : [])

      const perfRes = await api.get('/forecasting/modeles/performance/')
      setPerformance(perfRes.data)
    } catch (error) {
      console.error("Erreur lors du chargement des données:", error)
    } finally {
      setLoading(false)
    }
  }

  // Charger les données au chargement
  useEffect(() => {
    let active = true
    Promise.all([api.get('/forecasting/modeles/'), api.get('/forecasting/modeles/performance/')])
      .then(([modelsRes, perfRes]) => {
        if (!active) return
        const items = modelsRes.data?.data ?? modelsRes.data?.results ?? modelsRes.data ?? []
        setModels(Array.isArray(items) ? items : [])
        setPerformance(perfRes.data)
      })
      .catch(error => { if (active) console.error("Erreur lors du chargement des données:", error) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const startTraining = async () => {
    try {
      setLoading(true)
      await runForecast()
      toast.toast({
        title: t("aiModels.successTitle"),
        description: t("aiModels.trained"),
        variant: "default"
      })
      await fetchData()
    } catch (error: unknown) {
      const errorMessage = error && typeof error === 'object' && 'response' in error
        ? (error as { response?: { data?: { message?: string } } }).response?.data?.message || t("aiModels.genericError")
        : t("aiModels.genericError");
      toast.toast({
        title: t("aiModels.errorTitle"),
        description: errorMessage,
        variant: "destructive"
      })
    } finally {
      setLoading(false)
    }
  }

  const stateKey = (status: string) => (KNOWN_STATES as readonly string[]).includes(status) ? status : "unknown"
  const bestModel = models.reduce<Model | undefined>((best, current) =>
    (current.metrics?.score_pondere ?? -Infinity) > (best?.metrics?.score_pondere ?? -Infinity) ? current : best, models[0])
  const stableModel = models.reduce<Model | undefined>((best, current) =>
    (current.metrics?.RMSE ?? Infinity) < (best?.metrics?.RMSE ?? Infinity) ? current : best, models[0])
  // Sans exécution terminée, le backend renvoie 0 : la durée est inconnue, pas nulle.
  const trainingTime = performance?.run_id && performance.trainingTime > 0 ? performance.trainingTime : undefined
  const seconds = (value: number | undefined) => value === undefined ? "—" : t("aiModels.metrics.seconds", { value: fixed(value, 1) })

  return (
    <div className="ops-page space-y-6">
      <OperationsHeading
        title={t("aiModels.title")}
        description={t("aiModels.description")}
        actions={
          <Button onClick={startTraining} disabled={loading}>
            <Brain aria-hidden="true" />
            {loading ? t("aiModels.training") : t("aiModels.train")}
          </Button>
        }
      />

      <div className="ops-grid" role="group" aria-label={t("aiModels.metrics.label")}>
        <OperationsMetric label={t("aiModels.metrics.active")} value={performance?.activeModels ?? 0} icon={<Brain />} />
        <OperationsMetric label={t("aiModels.metrics.meanScore")} value={performance?.meanScore != null ? fixed(performance.meanScore, 4) : "—"}
          note={t("aiModels.metrics.meanScoreNote")} icon={<BarChart3 />} />
        <OperationsMetric label={t("aiModels.metrics.predictions")} value={performance?.predictionsMade ?? 0} icon={<TrendingUp />} />
        <OperationsMetric label={t("aiModels.metrics.duration")} value={seconds(trainingTime)} icon={<Timer />} />
      </div>

      <section aria-labelledby="models-status" className="ops-surface">
        <div className="p-4">
          <h2 id="models-status" className="ops-section-title">{t("aiModels.status.title")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("aiModels.status.description")}</p>
        </div>
        {loading ? (
          <p role="status" className="border-t border-border p-6 text-sm text-muted-foreground">{t("aiModels.status.loading")}</p>
        ) : models.length === 0 ? (
          <p className="border-t border-border p-6 text-center text-sm text-muted-foreground">{t("aiModels.status.empty")}</p>
        ) : (
          <div className="ops-ledger-scroller">
            <table className="w-full text-sm">
              <caption className="sr-only">{t("aiModels.status.table")}</caption>
              <thead className="bg-(--md-surface-container-low)">
                <tr>
                  <th scope="col" className={TH}>{t("aiModels.columns.name")}</th>
                  <th scope="col" className={TH}>{t("aiModels.columns.status")}</th>
                  <th scope="col" className={`${TH} text-right`}>{t("aiModels.columns.mae")}</th>
                  <th scope="col" className={`${TH} text-right`}>{t("aiModels.columns.rmse")}</th>
                  <th scope="col" className={`${TH} text-right`}>{t("aiModels.columns.mape")}</th>
                  <th scope="col" className={`${TH} text-right`}>{t("aiModels.columns.score")}</th>
                  <th scope="col" className={TH}>{t("aiModels.columns.lastTraining")}</th>
                </tr>
              </thead>
              <tbody>
                {models.map(model => (
                  <tr key={model.name} className="border-t border-border">
                    <td className={`${TD} font-medium`}>{model.name}</td>
                    <td className={TD}>
                      <span className="ops-pill" data-tone={STATE_TONE[model.status] ?? "neutral"}>{t(`aiModels.states.${stateKey(model.status)}`)}</span>
                    </td>
                    <td className={`${TD} text-right tabular-nums`}>{model.metrics ? fixed(model.metrics.MAE, 4) : "—"}</td>
                    <td className={`${TD} text-right tabular-nums`}>{model.metrics ? fixed(model.metrics.RMSE, 4) : "—"}</td>
                    <td className={`${TD} text-right tabular-nums`}>{model.metrics ? `${fixed(model.metrics.MAPE, 2)} %` : "—"}</td>
                    <td className={`${TD} text-right`}>
                      {model.metrics
                        ? <span className="ops-pill tabular-nums" data-tone={scoreTone(model.metrics.score_pondere)}>{fixed(model.metrics.score_pondere, 4)}</span>
                        : "—"}
                    </td>
                    <td className={`${TD} whitespace-nowrap text-muted-foreground`}>
                      {model.lastTraining ? formatDateTime(model.lastTraining) : t("aiModels.status.never")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="models-evaluation" className="ops-surface p-4">
          <h2 id="models-evaluation" className="ops-section-title">{t("aiModels.evaluation.title")}</h2>
          <Facts items={[
            { label: t("aiModels.evaluation.aggregation"), value: performance?.aggregation || "—" },
            { label: t("aiModels.evaluation.meanScore"), value: performance?.meanScore != null ? fixed(performance.meanScore, 4) : "—" },
            { label: t("aiModels.evaluation.duration"), value: seconds(trainingTime) },
            { label: t("aiModels.evaluation.run"), value: <span className="font-mono text-xs">{performance?.run_id ?? t("aiModels.evaluation.none")}</span> },
          ]} />
        </section>
        <section aria-labelledby="models-comparison" className="ops-surface p-4">
          <h2 id="models-comparison" className="ops-section-title">{t("aiModels.comparison.title")}</h2>
          <Facts items={[
            { label: t("aiModels.comparison.best"), value: bestModel?.name ?? "—" },
            { label: t("aiModels.comparison.stable"), value: stableModel?.name ?? "—" },
            { label: t("aiModels.comparison.products"), value: models[0]?.productCount ?? 0 },
          ]} />
        </section>
      </div>
    </div>
  )
}
