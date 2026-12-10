import type { ProductMovement, ChartDataPoint, StockMovement } from './types';

import { Search } from "lucide-react";
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

import { TabsContent } from "@/components/ui/tabs";

import { BarChart } from "@/components/charts/BarChart"
import { LineChart } from "@/components/charts/LineChart"

interface Props {
  analyticsSearchTerm: string;
  revenueError: boolean;
  revenueLoading: boolean;
  retryRevenue: () => void;
  productMovements: ProductMovement[];
  productMovementsLoading: boolean;
  revenueData: ChartDataPoint[];
  setAnalyticsSearchTerm: React.Dispatch<React.SetStateAction<string>>;
  setTimeRange: React.Dispatch<React.SetStateAction<"month" | "day" | "year">>;
  stockMovements: StockMovement[];
  stockMovementsLoading: boolean;
  timeRange: "month" | "day" | "year";
}
export function ProductAnalyticsPanel({ analyticsSearchTerm, revenueError, revenueLoading, retryRevenue, productMovements, productMovementsLoading, revenueData, setAnalyticsSearchTerm, setTimeRange, stockMovements, stockMovementsLoading, timeRange }: Props) {
  return (<TabsContent value="analytics">
          <div className="space-y-6">
            <Card>
              <CardContent className="pt-6">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input placeholder="Rechercher dans les analyses..." value={analyticsSearchTerm}
                    onChange={(e) => setAnalyticsSearchTerm(e.target.value)} className="pl-10" />
                </div>
              </CardContent>
            </Card>

            <div className="grid gap-6 lg:grid-cols-2">
              {/* ✅ Graphique mouvements — données réelles avec sélecteur jour/mois/année */}
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        Tendances des mouvements de stock
                        {stockMovements.length === 0 && !stockMovementsLoading && (
                          <span className="text-xs font-normal text-muted-foreground italic">(aucune donnée)</span>
                        )}
                        {stockMovementsLoading && (
                          <span className="text-xs font-normal text-muted-foreground italic">Chargement...</span>
                        )}
                      </CardTitle>
                      <CardDescription>
                        {timeRange === "day" ? "Mouvements journaliers" : timeRange === "year" ? "Mouvements annuels" : "Mouvements mensuels"} · données réelles
                      </CardDescription>
                    </div>
                    <div className="flex gap-1">
                      {(["day", "month", "year"] as const).map(r => (
                        <Button key={r} size="sm" variant={timeRange === r ? "default" : "outline"}
                          onClick={() => setTimeRange(r)} className="h-7 px-2 text-xs">
                          {r === "day" ? "Jour" : r === "month" ? "Mois" : "Année"}
                        </Button>
                      ))}
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  {stockMovements.length === 0 ? (
                    <div className="flex items-center justify-center h-[350px] text-muted-foreground text-sm">
                      {stockMovementsLoading ? "Chargement des données..." : "Aucun mouvement pour cette période"}
                    </div>
                  ) : (
                    <BarChart
                      data={stockMovements}
                      xAxisKey="period"
                      bars={[
                        { key: "inbound", name: "Entrées", color: "rgb(67, 110, 240)" },
                        { key: "outbound", name: "Sorties", color: "hsl(var(--destructive))" },
                        { key: "net", name: "Net", color: "hsl(var(--success))" },
                      ]}
                      height={350}
                    />
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        Mouvements par produit
                        {productMovements.length === 0 && !productMovementsLoading && (
                          <span className="text-xs font-normal text-muted-foreground italic">(aucune donnée)</span>
                        )}
                        {productMovementsLoading && (
                          <span className="text-xs font-normal text-muted-foreground italic">Chargement...</span>
                        )}
                      </CardTitle>
                      <CardDescription>Entrées, sorties et net par produit · données réelles</CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  {productMovements.length === 0 ? (
                    <div className="flex items-center justify-center h-[350px] text-muted-foreground text-sm">
                      {productMovementsLoading ? "Chargement des données..." : "Aucun mouvement par produit disponible"}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <div style={{ minWidth: '800px', width: `${productMovements.length * 80}px` }}>
                        <BarChart
                          data={productMovements.filter((p) =>
                            p.product.toLowerCase().includes(analyticsSearchTerm.toLowerCase())
                          )}
                          xAxisKey="product"
                          bars={[
                            { key: "inbound", name: "Entrées", color: "rgb(67, 110, 240)" },
                            { key: "outbound", name: "Sorties", color: "hsl(var(--destructive))" },
                            { key: "net", name: "Net", color: "hsl(var(--success))" },
                          ]}
                          height={350}
                        />
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Revenus */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  Revenus par catégorie

                </CardTitle>
                <CardDescription>Revenus mensuels par catégorie de produit</CardDescription>
              </CardHeader>
              <CardContent>
                {revenueLoading ? <p role="status">Chargement des revenus…</p> : revenueError ? <div role="alert" className="space-y-3"><p>Impossible de charger les revenus.</p><Button variant="outline" onClick={retryRevenue}>Réessayer</Button></div> : revenueData.length === 0 ? (
                  <div className="text-sm text-muted-foreground text-center py-8">Aucune donnée de revenus disponible</div>
                ) : (
                  <LineChart
                    data={revenueData}
                    xAxisKey="month"
                    lines={
                      Object.keys(revenueData[0] || {})
                            .filter(k => k !== "month" && k !== "actual")
                            .map((key, i) => ({
                              key, name: key,
                              color: ["rgb(67,110,240)", "hsl(var(--success))", "hsl(var(--warning))", "hsl(var(--destructive))"][i % 4],
                            }))
                    }
                    height={400}
                  />
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>);
}
