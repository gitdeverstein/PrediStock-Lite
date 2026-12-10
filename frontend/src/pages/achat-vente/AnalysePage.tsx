import { useId, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { useQuery } from "@tanstack/react-query"
import { getAnalytics, getBonCommandes, getDonneeVentes, getRemboursements } from "@/services/achatVenteService"
import { DollarSign, RefreshCw, RotateCcw, ShoppingCart, TrendingDown, TrendingUp } from "lucide-react"
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer,
} from "recharts"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { SearchBar } from "@/components/ui/search-bar"
import { OperationsHeading, OperationsMetric } from "@/components/operations/OperationsUI"
import { formatAmount as fmt } from "@/components/achat-vente/format"
import type { BonCommande, DonneeVente, Remboursement } from "@/types/achatVente"

type Flow = "tous" | "achats" | "ventes" | "remboursements"
type SeriesKey = "achats" | "ventes" | "remboursements"

/** Séries du graphique : couleur par token, libellé sous `analysis.flows.*`. */
const SERIES: { key: SeriesKey; color: string; gradient: string; label: string }[] = [
  { key: "achats", color: "var(--md-prediction)", gradient: "gAchats", label: "analysis.flows.purchases" },
  { key: "ventes", color: "var(--md-success)", gradient: "gVentes", label: "analysis.flows.sales" },
  { key: "remboursements", color: "var(--md-warning)", gradient: "gRembs", label: "analysis.flows.refunds" },
]

const FIELD_LABEL = "text-xs font-medium text-muted-foreground"

function buildComparison(
  commandes: BonCommande[],
  ventes: DonneeVente[],
  rembs: Remboursement[],
  groupBy: 'day' | 'month'
) {
  const map: Record<string, { date: string; fullDate: string; achats: number; ventes: number; remboursements: number; products: string[] }> = {}

  commandes.forEach(c => {
    if (!c.creer_le) return
    try {
      const d = new Date(c.creer_le)
      const k = groupBy === 'day' 
        ? d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" })
        : d.toLocaleDateString("fr-FR", { month: "short", year: "2-digit" })
      
      const sortKey = groupBy === 'day'
        ? d.toISOString().split('T')[0]
        : `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`

      if (!map[sortKey]) map[sortKey] = { date: k, fullDate: d.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" }), achats: 0, ventes: 0, remboursements: 0, products: [] }
      map[sortKey].achats += Number(c.montant_total || 0)
      
      c.lignes?.forEach(l => {
        if (l.product_name && !map[sortKey].products.includes(l.product_name)) {
          map[sortKey].products.push(l.product_name)
        }
      })
    } catch (e) { console.error("Date error", e) }
  })

  ventes.forEach(v => {
    if (!v.date_vente) return
    try {
      const d = new Date(v.date_vente)
      const k = groupBy === 'day' 
        ? d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" })
        : d.toLocaleDateString("fr-FR", { month: "short", year: "2-digit" })

      const sortKey = groupBy === 'day'
        ? d.toISOString().split('T')[0]
        : `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`

      if (!map[sortKey]) map[sortKey] = { date: k, fullDate: d.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" }), achats: 0, ventes: 0, remboursements: 0, products: [] }
      map[sortKey].ventes += Number(v.montant_total || 0)

      v.lignes?.forEach(l => {
        if (l.produit_name && !map[sortKey].products.includes(l.produit_name)) {
          map[sortKey].products.push(l.produit_name)
        }
      })
    } catch (e) { console.error("Date error", e) }
  })

  rembs.forEach(r => {
     if (!r.date_remboursement) return
     try {
       const d = new Date(r.date_remboursement)
       const k = groupBy === 'day' 
         ? d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" })
         : d.toLocaleDateString("fr-FR", { month: "short", year: "2-digit" })

       const sortKey = groupBy === 'day'
         ? d.toISOString().split('T')[0]
         : `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`

       if (!map[sortKey]) map[sortKey] = { date: k, fullDate: d.toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" }), achats: 0, ventes: 0, remboursements: 0, products: [] }
       map[sortKey].remboursements += Number(r.montant || 0)
     } catch (e) { console.error("Date error", e) }
  })

  return Object.entries(map)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(entry => entry[1])
}

export default function AnalysePage() {
  const { t } = useTranslation()
  const fieldId = useId()
  const { isLoading: loadA, refetch } = useQuery({
    queryKey: ["analytics"],
    queryFn: getAnalytics,
  })
  const { data: commandes = [] } = useQuery({ queryKey: ["bon-commandes"], queryFn: () => getBonCommandes() })
  const { data: ventes = [] }    = useQuery({ queryKey: ["donnee-ventes"],  queryFn: () => getDonneeVentes() })
  const { data: remboursements = [] } = useQuery({ queryKey: ["remboursements"], queryFn: () => getRemboursements() })

  const [dateDebut, setDateDebut] = useState<string>("")
  const [dateFin, setDateFin] = useState<string>("")
  const [typeFlux, setTypeFlux] = useState<Flow>("tous")
  const [rechercheProduit, setRechercheProduit] = useState<string>("")

  const commandsFiltrees = useMemo(() => {
    return commandes.filter(c => {
      if (c.status !== "Livré") return false;
      if (typeFlux === "ventes") return false;
      if (dateDebut && new Date(c.creer_le) < new Date(dateDebut)) return false;
      if (dateFin && new Date(c.creer_le) > new Date(dateFin + "T23:59:59")) return false;
      if (rechercheProduit) {
        return c.lignes?.some(l => l.product_name?.toLowerCase().includes(rechercheProduit.toLowerCase()));
      }
      return true;
    });
  }, [commandes, typeFlux, dateDebut, dateFin, rechercheProduit]);

  const salesFiltrees = useMemo(() => {
    return ventes.filter(v => {
      if (v.status !== "Livré") return false;
      if (typeFlux === "achats") return false;
      if (dateDebut && new Date(v.date_vente) < new Date(dateDebut)) return false;
      if (dateFin && new Date(v.date_vente) > new Date(dateFin + "T23:59:59")) return false;
      if (rechercheProduit) {
        return v.lignes?.some(l => l.produit_name?.toLowerCase().includes(rechercheProduit.toLowerCase()));
      }
      return true;
    });
  }, [ventes, typeFlux, dateDebut, dateFin, rechercheProduit]);

  const rembsFiltrees = useMemo(() => {
    return remboursements.filter(r => {
      // Pour les calculs de metrics, "réglé" est exclu, mais pour le flux temporel (graph), on garde tout ou on filtre ?
      // L'utilisateur dit : "si le remboursement est réglé... alors il n'est plus pris en compte dans les calculs"
      // Ça s'applique surtout aux metric cards. Pour le graph d'analyse, c'est mieux de montrer l'historique.
      if (typeFlux !== "tous" && typeFlux !== "remboursements") return false;
      if (dateDebut && new Date(r.date_remboursement) < new Date(dateDebut)) return false;
      if (dateFin && new Date(r.date_remboursement) > new Date(dateFin + "T23:59:59")) return false;
      return true;
    })
  }, [remboursements, typeFlux, dateDebut, dateFin])

  const groupBy = useMemo(() => {
    if (dateDebut && dateFin) {
      const diffTime = Math.abs(new Date(dateFin).getTime() - new Date(dateDebut).getTime());
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)); 
      if (diffDays <= 31) return 'day';
    }
    return 'month';
  }, [dateDebut, dateFin]);

  const chartData = useMemo(() => buildComparison(commandsFiltrees, salesFiltrees, rembsFiltrees, groupBy), [commandsFiltrees, salesFiltrees, rembsFiltrees, groupBy]);

  const analytics = useMemo(() => {
    const totalAchats = commandsFiltrees.reduce((acc, c) => acc + Number(c.montant_total || 0), 0);
    const totalVentes = salesFiltrees.reduce((acc, v) => acc + Number(v.montant_total || 0), 0);
    
    // Pour les metrics cards de remboursement, on ne prend que ceux NON RÉGLÉS
    const pendingRembs = rembsFiltrees.filter(r => r.statut_reglement !== "Réglé");
    const aEncaisser = pendingRembs.filter(r => r.source_type === "Achat").reduce((s, r) => s + Number(r.montant), 0);
    const aRembourser = pendingRembs.filter(r => r.source_type === "Vente").reduce((s, r) => s + Number(r.montant), 0);
    const totalRembsPending = aEncaisser + aRembourser;

    const margin = totalVentes - totalAchats - aRembourser;
    
    return {
      total_purchases: totalAchats,
      total_sales: totalVentes,
      total_rembs: totalRembsPending,
      a_encaisser: aEncaisser,
      a_rembourser: aRembourser,
      margin: margin,
      purchase_count: commandsFiltrees.length,
      sale_count: salesFiltrees.length,
      remb_count: pendingRembs.length
    }
  }, [commandsFiltrees, salesFiltrees, rembsFiltrees]);

  const marginPositive = analytics.margin >= 0
  const visibleSeries = SERIES.filter(s => typeFlux === "tous" || typeFlux === s.key)
  const seriesByKey = new Map(SERIES.map(s => [s.key, s]))
  type ChartPoint = (typeof chartData)[number]

  const flowOptions: { value: Flow; label: string }[] = [
    { value: "tous", label: t("analysis.flows.all") },
    { value: "achats", label: t("analysis.flows.purchases") },
    { value: "ventes", label: t("analysis.flows.sales") },
    { value: "remboursements", label: t("analysis.flows.refunds") },
  ]

  return (
    <div className="ops-page">
      <OperationsHeading title={t("analysis.title")} description={t("analysis.description")} actions={
        <Button variant="outlined" onClick={() => refetch()}>
          <RefreshCw className={loadA ? "animate-spin" : ""} /> {t("ledger.refresh")}
        </Button>
      } />

      <div className="ops-grid" role="group" aria-label={t("analysis.metrics.label")}>
        <OperationsMetric label={t("analysis.metrics.purchases")} value={fmt(analytics.total_purchases)}
          note={t("analysis.metrics.purchasesNote", { count: analytics.purchase_count })} icon={<ShoppingCart />} />
        <OperationsMetric label={t("analysis.metrics.sales")} value={fmt(analytics.total_sales)}
          note={t("analysis.metrics.salesNote", { count: analytics.sale_count })} icon={<DollarSign />} />
        <OperationsMetric label={t("analysis.metrics.refunds")} value={fmt(analytics.total_rembs)}
          note={t("analysis.metrics.refundsNote", { collect: fmt(analytics.a_encaisser), pay: fmt(analytics.a_rembourser) })} icon={<RotateCcw />} />
        <OperationsMetric label={t("analysis.metrics.margin")} value={fmt(analytics.margin)}
          note={<span className={`inline-flex items-center gap-1 font-medium ${marginPositive ? "text-(--md-success)" : "text-(--md-error)"}`}>
            {marginPositive ? <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" /> : <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />}
            {marginPositive ? t("analysis.metrics.profit") : t("analysis.metrics.deficit")}
          </span>}
          icon={marginPositive ? <TrendingUp /> : <TrendingDown />} />
      </div>

      <div className="ops-surface grid items-end gap-4 p-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_auto]"
        role="group" aria-label={t("analysis.filters.label")}>
        <div className="grid gap-1.5">
          <span className={FIELD_LABEL} aria-hidden="true">{t("analysis.filters.product")}</span>
          <SearchBar label={t("analysis.filters.product")} placeholder={t("analysis.filters.productPlaceholder")}
            value={rechercheProduit} onValueChange={setRechercheProduit} />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={`${fieldId}-flow`} className={FIELD_LABEL}>{t("analysis.filters.flow")}</label>
          <NativeSelect id={`${fieldId}-flow`} value={typeFlux}
            onChange={e => { const val = e.target.value; if (val === "tous" || val === "achats" || val === "ventes" || val === "remboursements") setTypeFlux(val) }}>
            {flowOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={`${fieldId}-from`} className={FIELD_LABEL}>{t("analysis.filters.from")}</label>
          <Input id={`${fieldId}-from`} type="date" value={dateDebut} onChange={(e) => setDateDebut(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={`${fieldId}-to`} className={FIELD_LABEL}>{t("analysis.filters.to")}</label>
          <Input id={`${fieldId}-to`} type="date" value={dateFin} onChange={(e) => setDateFin(e.target.value)} />
        </div>
        <Button variant="text" onClick={() => { setDateDebut(""); setDateFin(""); setTypeFlux("tous"); setRechercheProduit(""); }}>
          {t("analysis.filters.reset")}
        </Button>
      </div>

      <section className="ops-surface p-4 sm:p-6" aria-labelledby={`${fieldId}-chart`}>
        <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id={`${fieldId}-chart`} className="text-title font-semibold">{t("analysis.chart.title")}</h2>
            <p className="text-sm text-muted-foreground">{groupBy === 'day' ? t("analysis.chart.byDay") : t("analysis.chart.byMonth")}</p>
          </div>
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            {visibleSeries.map(s => (
              <li key={s.key} className="inline-flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} aria-hidden="true" />{t(s.label)}
              </li>
            ))}
          </ul>
        </div>

        {chartData.length > 0 ? (
          <div role="img" aria-label={t("analysis.chart.label")}>
            <ResponsiveContainer width="100%" height={350}>
              <AreaChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <defs>
                  {SERIES.map(s => (
                    <linearGradient key={s.key} id={s.gradient} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={s.color} stopOpacity={0.25} /><stop offset="95%" stopColor={s.color} stopOpacity={0} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--md-outline-variant)" />
                <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "var(--md-on-surface-variant)" }} dy={10} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "var(--md-on-surface-variant)" }} tickFormatter={v => `${(v / 1000).toFixed(0)}k`} />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null
                    const data = payload[0].payload as ChartPoint
                    return (
                      <div className="min-w-56 space-y-3 rounded-(--md-radius-md) border bg-(--md-surface-container-lowest) p-3 text-sm shadow-(--md-shadow-soft)">
                        <p className="text-xs font-medium text-muted-foreground">{data.fullDate}</p>
                        <div className="space-y-1.5">
                          {payload.map(p => {
                            const series = seriesByKey.get(String(p.dataKey) as SeriesKey)
                            return (
                              <div key={String(p.dataKey)} className="flex items-center justify-between gap-4">
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="h-2 w-2 rounded-full" style={{ background: series?.color }} aria-hidden="true" />
                                  {series ? t(series.label) : String(p.name)}
                                </span>
                                <span className="font-semibold tabular-nums">{fmt(Number(p.value))}</span>
                              </div>
                            )
                          })}
                        </div>
                        {data.products.length > 0 && (
                          <div className="border-t pt-2">
                            <p className="mb-1 text-xs text-muted-foreground">{t("analysis.chart.products")}</p>
                            <div className="flex flex-wrap gap-1">
                              {data.products.slice(0, 5).map(pn => (
                                <span key={pn} className="ops-pill" data-tone="neutral">{pn}</span>
                              ))}
                              {data.products.length > 5 && <span className="text-xs text-muted-foreground">{t("analysis.chart.more", { count: data.products.length - 5 })}</span>}
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  }}
                />
                {visibleSeries.map(s => (
                  <Area key={s.key} type="monotone" dataKey={s.key} stroke={s.color} strokeWidth={2.5} fill={`url(#${s.gradient})`} />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="flex h-87.5 items-center justify-center rounded-(--md-radius-lg) border border-dashed text-sm text-muted-foreground">
            {t("analysis.chart.empty")}
          </div>
        )}
      </section>
    </div>
  )
}
