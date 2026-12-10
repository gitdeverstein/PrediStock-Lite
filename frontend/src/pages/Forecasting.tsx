import { useState, useMemo, useCallback, useEffect } from "react"
import { Trans, useTranslation } from "react-i18next"
import { Brain, TrendingUp, Target, RefreshCw, CheckCircle, Play, LoaderCircle, CalendarClock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { LineChart } from "@/components/charts/LineChart"
import { OperationsHeading, OperationsMetric, PageControls } from "@/components/operations/OperationsUI"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { toast } from "@/components/ui/use-toast"
import recommendationService from "@/services/recommendationService"
import { Recommendation, Prediction } from "@/types/types"
import { isAxiosError } from "axios"

type RecommendationStatus = "critical" | "order_now" | "monitor" | "sufficient"
type PillTone = "danger" | "warning" | "success" | "neutral"

const STATUS_TONE: Record<RecommendationStatus, PillTone> = { critical: "danger", order_now: "warning", monitor: "neutral", sufficient: "success" }
const PRIORITY_TONE: Record<string, PillTone> = { HAUTE: "danger", MOYENNE: "warning", BASSE: "neutral" }
const PERIODS = [7, 14, 30, 90]
const PREDICTIONS_PER_PAGE = 20

export default function Forecasting(): React.JSX.Element {
  const { t } = useTranslation()
  const [selectedPeriod, setSelectedPeriod] = useState("30")
  const [selectedModel, setSelectedModel] = useState("")
  const [recommendations, setRecommendations] = useState<Recommendation[]>([])
  const [predictions, setPredictions] = useState<Prediction[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [applyingId, setApplyingId] = useState<number | null>(null)
  const [launchingPipeline, setLaunchingPipeline] = useState(false)
  const [predictionPage, setPredictionPage] = useState(1)

  // ── Chargement des données ────────────────────────────────────────────────
  const loadData = useCallback(() => Promise.all([
    recommendationService.getAll(),
    recommendationService.getPredictions(),
  ]).then(([recs, preds]) => {
    setRecommendations(recs)
    setPredictions(preds)
    setError(null)
  }).catch((err: unknown) => {
    console.error("Erreur données forecasting:", err)
    setError("Impossible de charger les données.")
  }).finally(() => setLoading(false)), [])

  const fetchData = useCallback(() => {
    setLoading(true)
    setError(null)
    return loadData()
  }, [loadData])

  // Chargement initial : `loading` vaut déjà true, aucun setState synchrone ici.
  useEffect(() => { void loadData() }, [loadData])

  // ── Lancement du pipeline ─────────────────────────────────────────────────
  const handleLaunchPipeline = async () => {
    setLaunchingPipeline(true)
    try {
      const result = await recommendationService.runPrediction()
      toast({
        title: t("forecasting.toasts.launchedTitle"),
        description: result.message || t("forecasting.toasts.launchedText"),
        variant: "default",
      })
      // Recharger après quelques secondes
      setTimeout(() => fetchData(), 3000)
    } catch (err: unknown) {
      let message = t("forecasting.toasts.launchErrorText")
      if (isAxiosError(err)) {
        const data = err.response?.data
        message = data?.error || data?.detail || data?.message || (typeof data === 'string' ? data : message)
      }

      toast({
        title: t("forecasting.toasts.launchErrorTitle"),
        description: message,
        variant: "destructive",
      })
      console.error("Pipeline error:", err)
    } finally {
      setLaunchingPipeline(false)
    }
  }

  // ── Helpers ───────────────────────────────────────────────────────────────
  const calculateDaysUntilPrediction = (predictionDate: string): number => {
    const today = new Date()
    const prediction = new Date(predictionDate)
    const diffTime = prediction.getTime() - today.getTime()
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24))
  }

  const getRecommendationStatus = (r: Recommendation): RecommendationStatus => {
    if (r.est_applique) return "sufficient"
    const days = calculateDaysUntilPrediction(r.date_prediction)
    if (days <= 0) return "critical"
    if (days <= 7) return "order_now"
    if (days <= 14) return "monitor"
    return "sufficient"
  }

  const priorityPill = (priority: string) => {
    const key = priority?.toUpperCase()
    const tone = PRIORITY_TONE[key]
    if (!tone) return <span className="ops-pill" data-tone="neutral">{priority || "—"}</span>
    return <span className="ops-pill" data-tone={tone}>{t(`forecasting.priority.${key}`)}</span>
  }

  const handleApply = async (id: number) => {
    setApplyingId(id)
    const ok = await recommendationService.apply(id)
    if (ok) {
      setRecommendations(prev => prev.map(r => r.id === id ? { ...r, est_applique: true } : r))
      toast({ title: t("forecasting.toasts.appliedTitle"), description: t("forecasting.toasts.appliedText"), variant: "default" })
    } else {
      toast({ title: t("forecasting.toasts.applyErrorTitle"), description: t("forecasting.toasts.applyErrorText"), variant: "destructive" })
    }
    setApplyingId(null)
  }

  // ── Métriques réelles ─────────────────────────────────────────────────────
  const totalRecs = recommendations.length
  const critiques = recommendations.filter(r => getRecommendationStatus(r) === "critical").length
  const aCommander = recommendations.filter(r => getRecommendationStatus(r) === "order_now").length
  const appliquees = recommendations.filter(r => r.est_applique).length

  // Graphique des prédictions réelles si disponibles
  const modelesDisponibles = useMemo(() =>
    [...new Set(predictions.map(p => p.modele_utilise).filter(Boolean))],
    [predictions]
  )

  const activeModel = selectedModel || modelesDisponibles[0] || ""
  const predictionsFiltrees = useMemo(() => {
    let filtered = predictions
    if (activeModel)
      filtered = filtered.filter(p => p.modele_utilise === activeModel)
    const days = parseInt(selectedPeriod)
    const limit = new Date()
    limit.setDate(limit.getDate() + days)
    filtered = filtered.filter(p => new Date(p.date_prediction) <= limit)
    return filtered.slice(0, 8).map(p => ({
      month: new Date(p.date_prediction).toLocaleDateString('fr-FR', { month: 'short', day: 'numeric' }),
      stock_prevu: p.stock_prevu,
      import_qty: p.import_qty,
      export_qty: p.export_qty,
    }))
  }, [predictions, activeModel, selectedPeriod])

  const predictionPages = Math.max(1, Math.ceil(predictions.length / PREDICTIONS_PER_PAGE))
  const currentPredictionPage = Math.min(predictionPage, predictionPages)
  const pagedPredictions = predictions.slice((currentPredictionPage - 1) * PREDICTIONS_PER_PAGE, currentPredictionPage * PREDICTIONS_PER_PAGE)

  const launchButton = (variant: "filled" | "outlined", label: string) => (
    <Button variant={variant} onClick={handleLaunchPipeline} disabled={launchingPipeline}>
      {launchingPipeline ? <LoaderCircle className="animate-spin" /> : <Play />}
      {launchingPipeline ? t("forecasting.launching") : label}
    </Button>
  )

  return (
    <div className="ops-page">
      <OperationsHeading title={t("forecasting.title")} description={t("forecasting.description")} actions={<>
        <Button variant="outlined" onClick={() => void fetchData()} disabled={loading}>
          <RefreshCw className={loading ? 'animate-spin' : ''} /> {t("forecasting.refresh")}
        </Button>
        {launchButton("filled", t("forecasting.launch"))}
      </>} />

      {/* ── Métriques ── */}
      <div className="ops-grid" role="group" aria-label={t("forecasting.metrics.label")}>
        <OperationsMetric label={t("forecasting.metrics.recommendations")} value={totalRecs.toString()} note={t("forecasting.metrics.recommendationsNote")} icon={<Brain />} />
        <OperationsMetric label={t("forecasting.metrics.critical")} value={critiques.toString()} note={t("forecasting.metrics.criticalNote")} icon={<Target />} />
        <OperationsMetric label={t("forecasting.metrics.toOrder")} value={aCommander.toString()} note={t("forecasting.metrics.toOrderNote")} icon={<TrendingUp />} />
        <OperationsMetric label={t("forecasting.metrics.applied")} value={appliquees.toString()} note={t("forecasting.metrics.appliedNote")} icon={<CheckCircle />} />
      </div>

      {/* ── Graphique ── */}
      <Card className="ops-surface">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>{t("forecasting.chart.title")}</CardTitle>
              <CardDescription>
                {predictions.length > 0 ? t("forecasting.chart.loaded", { count: predictions.length }) : t("forecasting.chart.launchHint")}
              </CardDescription>
            </div>
            {predictions.length > 0 && <div className="flex max-w-full flex-wrap items-center gap-2">
              <Select value={activeModel} onValueChange={setSelectedModel}>
                <SelectTrigger className="w-40 max-w-full" aria-label={t("forecasting.chart.model")}>
                  <SelectValue placeholder={t("forecasting.chart.modelPlaceholder")} />
                </SelectTrigger>
                <SelectContent>
                  {modelesDisponibles.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={selectedPeriod} onValueChange={setSelectedPeriod}>
                <SelectTrigger className="w-32 max-w-full" aria-label={t("forecasting.chart.horizon")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERIODS.map(days => <SelectItem key={days} value={String(days)}>{t("forecasting.chart.days", { count: days })}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>}
          </div>
        </CardHeader>
        <CardContent>
          {predictions.length === 0 ? (
            <div className="flex min-h-36 flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-4 text-center text-muted-foreground">
              <Brain className="h-8 w-8 text-(--md-prediction)" aria-hidden="true" />
              <p>{t("forecasting.chart.empty")}</p>
            </div>
          ) : (
            <LineChart
              data={predictionsFiltrees}
              xAxisKey="month"
              lines={[
                { key: "stock_prevu", name: t("forecasting.chart.stock"), color: "var(--md-prediction)" },
                { key: "import_qty", name: t("forecasting.chart.import"), color: "var(--md-success)" },
                { key: "export_qty", name: t("forecasting.chart.export"), color: "var(--md-error)" },
              ]}
              height={400}
            />
          )}
        </CardContent>
      </Card>

      {/* ── Résultats ── */}
      <Tabs defaultValue="recommendations" className="space-y-4">
        <TabsList className="ops-tabs grid h-auto w-full grid-cols-3 gap-1 [&>button]:whitespace-normal [&>button]:break-words max-sm:[&>button]:px-1 max-sm:[&>button]:text-xs" aria-label={t("forecasting.tabs.label")}>
          <TabsTrigger value="recommendations">{t("forecasting.tabs.recommendations")}</TabsTrigger>
          <TabsTrigger value="predictions">{t("forecasting.tabs.predictions")}</TabsTrigger>
          <TabsTrigger value="seasonality">{t("forecasting.tabs.seasonality")}</TabsTrigger>
        </TabsList>

        {/* Recommandations */}
        <TabsContent value="recommendations">
          <Card className="ops-surface">
            <CardHeader>
              <CardTitle>{t("forecasting.recommendations.title")}</CardTitle>
              <CardDescription>{t("forecasting.recommendations.description")}</CardDescription>
            </CardHeader>
            <CardContent>
              {loading ? (
                <p role="status" className="flex h-32 items-center justify-center gap-2 text-muted-foreground">
                  <LoaderCircle className="h-4 w-4 animate-spin" />{t("forecasting.recommendations.loading")}
                </p>
              ) : error ? (
                <div role="alert" className="flex flex-col items-center justify-center gap-3 rounded-lg bg-(--md-error-container) p-6 text-center text-(--md-on-error-container)">
                  <p>{t("forecasting.recommendations.error")}</p>
                  <Button variant="outlined" onClick={() => void fetchData()}>{t("forecasting.retry")}</Button>
                </div>
              ) : recommendations.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
                  <p className="font-medium">{t("forecasting.recommendations.empty")}</p>
                  <p className="max-w-sm text-sm text-muted-foreground">{t("forecasting.recommendations.emptyHint")}</p>
                  {launchButton("outlined", t("forecasting.recommendations.generate"))}
                </div>
              ) : (
                <div className="rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead scope="col">{t("forecasting.recommendations.columns.product")}</TableHead>
                        <TableHead scope="col" className="hidden text-right lg:table-cell">{t("forecasting.recommendations.columns.stock")}</TableHead>
                        <TableHead scope="col" className="hidden text-right md:table-cell">{t("forecasting.recommendations.columns.date")}</TableHead>
                        <TableHead scope="col" className="text-right">{t("forecasting.recommendations.columns.daysLeft")}</TableHead>
                        <TableHead scope="col" className="hidden text-right sm:table-cell">{t("forecasting.recommendations.columns.quantity")}</TableHead>
                        <TableHead scope="col" className="hidden text-right 2xl:table-cell">{t("forecasting.recommendations.columns.price")}</TableHead>
                        <TableHead scope="col" className="hidden 2xl:table-cell">{t("forecasting.recommendations.columns.type")}</TableHead>
                        <TableHead scope="col" className="hidden lg:table-cell">{t("forecasting.recommendations.columns.priority")}</TableHead>
                        <TableHead scope="col" className="hidden sm:table-cell">{t("forecasting.recommendations.columns.status")}</TableHead>
                        <TableHead scope="col" className="text-right"><span className="sr-only">{t("forecasting.recommendations.columns.actions")}</span></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {recommendations.map((rec, index) => {
                        const status = getRecommendationStatus(rec)
                        const days = calculateDaysUntilPrediction(rec.date_prediction)
                        const name = rec.product_details?.name || t("forecasting.productNumber", { id: rec.product })
                        return (
                          <TableRow key={rec.id ?? `rec-${index}`}>
                            <TableCell className="font-medium">{name}</TableCell>
                            <TableCell className="hidden text-right tabular-nums lg:table-cell">{rec.product_details?.current_stock ?? "—"}</TableCell>
                            <TableCell className="hidden text-right text-sm tabular-nums text-muted-foreground md:table-cell">
                              {rec.date_prediction ? new Date(rec.date_prediction).toLocaleDateString('fr-FR') : "—"}
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-right tabular-nums">
                              {days <= 0
                                ? <span className="font-semibold text-(--md-error)">{t("forecasting.recommendations.overdue")}</span>
                                : <span className={days <= 7 ? "font-semibold" : undefined}>{t("forecasting.recommendations.daysLeft", { count: days })}</span>}
                            </TableCell>
                            <TableCell className="hidden text-right font-semibold tabular-nums sm:table-cell">{rec.quantite_suggeree ?? "—"}</TableCell>
                            <TableCell className="hidden whitespace-nowrap text-right tabular-nums 2xl:table-cell">
                              {rec.prix_estime ? t("forecasting.price", { price: rec.prix_estime.toLocaleString('fr-MG') }) : "—"}
                            </TableCell>
                            <TableCell className="hidden text-sm capitalize 2xl:table-cell">{rec.type_recommandation || "—"}</TableCell>
                            <TableCell className="hidden lg:table-cell">{priorityPill(rec.priority)}</TableCell>
                            <TableCell className="hidden sm:table-cell"><span className="ops-pill" data-tone={STATUS_TONE[status]}>{t(`forecasting.status.${status}`)}</span></TableCell>
                            <TableCell className="text-right">
                              {!rec.est_applique ? (
                                <Button size="sm" variant="tonal" className="max-sm:size-9 max-sm:p-0" disabled={applyingId === rec.id}
                                  aria-label={t("forecasting.recommendations.applyLabel", { name })}
                                  onClick={() => handleApply(rec.id)}>
                                  {applyingId === rec.id ? <LoaderCircle className="animate-spin" /> : <CheckCircle />}
                                  <span className="hidden sm:inline">{applyingId === rec.id ? t("forecasting.recommendations.applying") : t("forecasting.recommendations.apply")}</span>
                                </Button>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                  <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" /><span className="max-sm:sr-only">{t("forecasting.recommendations.applied")}</span>
                                </span>
                              )}
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Prédictions détaillées */}
        <TabsContent value="predictions">
          <Card className="ops-surface">
            <CardHeader>
              <CardTitle>{t("forecasting.predictions.title")}</CardTitle>
              <CardDescription>{t("forecasting.predictions.description")}</CardDescription>
            </CardHeader>
            <CardContent>
              {predictions.length === 0 ? (
                <div className="flex h-32 flex-col items-center justify-center gap-2 text-center">
                  <p className="font-medium">{t("forecasting.predictions.empty")}</p>
                  <p className="text-sm text-muted-foreground">{t("forecasting.predictions.emptyHint")}</p>
                </div>
              ) : (
                <>
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead scope="col">{t("forecasting.predictions.columns.product")}</TableHead>
                          <TableHead scope="col" className="hidden md:table-cell">{t("forecasting.predictions.columns.date")}</TableHead>
                          <TableHead scope="col" className="text-right">{t("forecasting.predictions.columns.stock")}</TableHead>
                          <TableHead scope="col" className="hidden text-right sm:table-cell">{t("forecasting.predictions.columns.import")}</TableHead>
                          <TableHead scope="col" className="hidden text-right sm:table-cell">{t("forecasting.predictions.columns.export")}</TableHead>
                          <TableHead scope="col">{t("forecasting.predictions.columns.rupture")}</TableHead>
                          <TableHead scope="col" className="hidden lg:table-cell">{t("forecasting.predictions.columns.model")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pagedPredictions.map((pred, index) => (
                          <TableRow key={pred.id ?? `pred-${index}`}>
                            <TableCell className="font-medium">{pred.product_name || t("forecasting.productNumber", { id: pred.product })}</TableCell>
                            <TableCell className="hidden tabular-nums md:table-cell">{new Date(pred.date_prediction).toLocaleDateString('fr-FR')}</TableCell>
                            <TableCell className="text-right font-semibold tabular-nums">{pred.stock_prevu?.toFixed(0) ?? "—"}</TableCell>
                            <TableCell className="hidden text-right sm:table-cell"><span className="ops-delta" data-direction="in">+{pred.import_qty?.toFixed(0) ?? 0}</span></TableCell>
                            <TableCell className="hidden text-right sm:table-cell"><span className="ops-delta" data-direction="out">−{pred.export_qty?.toFixed(0) ?? 0}</span></TableCell>
                            <TableCell>
                              {pred.rupture
                                ? <span className="ops-pill" data-tone="danger">{t("forecasting.predictions.rupture")}</span>
                                : <span className="ops-pill" data-tone="success">{t("forecasting.predictions.covered")}</span>}
                            </TableCell>
                            <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">{pred.modele_utilise}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <PageControls page={currentPredictionPage} totalPages={predictionPages} onPageChange={setPredictionPage} label={t("forecasting.predictions.pagination")}
                    summary={<Trans i18nKey="forecasting.predictions.summary" count={predictions.length}
                      values={{ page: currentPredictionPage, total: predictionPages, count: predictions.length }}
                      components={{ strong: <span className="font-medium text-foreground" /> }} />} />
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="seasonality">
          <Card className="ops-surface">
            <CardHeader>
              <CardTitle>{t("forecasting.seasonality.title")}</CardTitle>
              <CardDescription>{t("forecasting.seasonality.description")}</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="flex items-center gap-2 text-muted-foreground">
                <CalendarClock className="h-4 w-4" aria-hidden="true" />{t("forecasting.seasonality.unavailable")}
              </p>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
