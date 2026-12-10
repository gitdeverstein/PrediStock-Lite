import { Link } from "react-router-dom"
import { ArrowDownLeft, ArrowUpRight, ArrowRight, Package } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { StockMouvement } from "@/types/types"

const labels: Record<string, string> = { IN: "Entrée", OUT: "Sortie", RETURN: "Retour", SCRAP: "Mise au rebut", ADJUSTMENT: "Ajustement", ALLOCATION: "Allocation" }
const number = new Intl.NumberFormat('fr-FR')
const date = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })

export type RecentMovement = StockMouvement & { produit_display_name?: string; produit_name?: string; produit_dv_name?: string }

export function RecentMovements({ rows, loading, failed }: { rows: RecentMovement[]; loading: boolean; failed: boolean }) {
  return <section className="ops-surface" aria-labelledby="ops-movements">
    <div className="ops-section-head">
      <h2 className="ops-section-title" id="ops-movements">Mouvements récents</h2>
      <Button variant="ghost" asChild><Link to="/stock?vue=historique">Voir l’historique <ArrowRight /></Link></Button>
    </div>
    {failed ? <p role="alert" className="px-4 pb-4 text-sm text-muted-foreground">Historique indisponible. Utilisez Actualiser pour réessayer.</p>
      : loading ? <p role="status" className="px-4 pb-4 text-sm text-muted-foreground">Chargement des mouvements…</p>
      : rows.length === 0 ? <p className="px-4 pb-4 text-sm text-muted-foreground">Aucun mouvement enregistré.</p>
      : <ul>{rows.map(row => {
        const time = new Date(row.timestamp || row.date)
        const Icon = row.movement_type === 'IN' ? ArrowDownLeft : row.movement_type === 'OUT' ? ArrowUpRight : Package
        return <li key={row.id} className="flex items-center gap-3 border-t px-4 py-2.5 text-sm">
          <span className="ops-metric-icon" aria-hidden="true"><Icon /></span>
          <div className="min-w-0 flex-1">
            <p className="break-words font-semibold">{row.produit_display_name || row.produit_dv_name || row.produit_name || row.product_name || row.produit_nom || row.product_details?.name || (row.produit ? `Produit nº ${row.produit}` : 'Produit non renseigné')}</p>
            <p className="text-xs text-muted-foreground">{labels[row.movement_type] ?? row.movement_type}{Number.isFinite(time.getTime()) ? ` · ${date.format(time)}` : ''}</p>
          </div>
          <span className="shrink-0 font-semibold tabular-nums">{number.format(row.quantity)}</span>
        </li>
      })}</ul>}
  </section>
}