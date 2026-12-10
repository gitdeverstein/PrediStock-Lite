import type { ProductMovement, ChartDataPoint, StockMovement } from './types';
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { SearchBar } from "@/components/ui/search-bar"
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

const RANGES = ["day", "month", "year"] as const
/** Series colours come from the theme so charts follow the accent and, later, dark mode. */
const MOVEMENT_COLORS = { inbound: "var(--md-primary)", outbound: "var(--md-error)", net: "var(--md-success)" }
const CATEGORY_COLORS = ["var(--md-primary)", "var(--md-prediction)", "var(--md-success)", "var(--md-brand-ink)"]

export function ProductAnalyticsPanel({ analyticsSearchTerm, revenueError, revenueLoading, retryRevenue, productMovements, productMovementsLoading, revenueData, setAnalyticsSearchTerm, setTimeRange, stockMovements, stockMovementsLoading, timeRange }: Props) {
  const { t } = useTranslation()
  const movementBars = (["inbound", "outbound", "net"] as const).map(key => ({ key, name: t(`products.analytics.${key}`), color: MOVEMENT_COLORS[key] }))
  const query = analyticsSearchTerm.trim().toLowerCase()
  const filteredProductMovements = query ? productMovements.filter(p => p.product.toLowerCase().includes(query)) : productMovements

  return (<TabsContent value="analytics">
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle>{t("products.analytics.trendsTitle")}</CardTitle>
                      <CardDescription>{t(`products.analytics.trendsDescription.${timeRange}`)}</CardDescription>
                    </div>
                    <div role="group" aria-label={t("products.analytics.rangeLabel")} className="flex gap-1">
                      {RANGES.map(range => (
                        <Button key={range} size="sm" variant={timeRange === range ? "filled" : "outlined"}
                          aria-pressed={timeRange === range} onClick={() => setTimeRange(range)} className="h-9 px-3 text-xs">
                          {t(`products.analytics.ranges.${range}`)}
                        </Button>
                      ))}
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  {stockMovements.length === 0 ? (
                    <div role={stockMovementsLoading ? "status" : undefined} className="flex h-[350px] items-center justify-center text-sm text-muted-foreground">
                      {stockMovementsLoading ? t("products.analytics.loadingData") : t("products.analytics.emptyPeriod")}
                    </div>
                  ) : (
                    <BarChart data={stockMovements} xAxisKey="period" bars={movementBars} height={350} />
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>{t("products.analytics.byProductTitle")}</CardTitle>
                  <CardDescription>{t("products.analytics.byProductDescription")}</CardDescription>
                  {productMovements.length > 0 && (
                    <SearchBar
                      className="pt-2"
                      label={t("products.analytics.searchLabel")}
                      placeholder={t("products.analytics.searchPlaceholder")}
                      value={analyticsSearchTerm}
                      onValueChange={setAnalyticsSearchTerm}
                    />
                  )}
                </CardHeader>
                <CardContent>
                  {productMovements.length === 0 ? (
                    <div role={productMovementsLoading ? "status" : undefined} className="flex h-[350px] items-center justify-center text-sm text-muted-foreground">
                      {productMovementsLoading ? t("products.analytics.loadingData") : t("products.analytics.emptyByProduct")}
                    </div>
                  ) : filteredProductMovements.length === 0 ? (
                    <div className="flex h-[350px] items-center justify-center text-sm text-muted-foreground">
                      {t("products.analytics.noMatch", { query: analyticsSearchTerm.trim() })}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <div style={{ minWidth: '800px', width: `${filteredProductMovements.length * 80}px` }}>
                        <BarChart data={filteredProductMovements} xAxisKey="product" bars={movementBars} height={350} />
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle>{t("products.analytics.revenueTitle")}</CardTitle>
                <CardDescription>{t("products.analytics.revenueDescription")}</CardDescription>
              </CardHeader>
              <CardContent>
                {revenueLoading ? <p role="status" className="text-muted-foreground">{t("products.analytics.revenueLoading")}</p> : revenueError ? <div role="alert" className="space-y-3"><p>{t("products.analytics.revenueError")}</p><Button variant="outlined" onClick={retryRevenue}>{t("products.analytics.retry")}</Button></div> : revenueData.length === 0 ? (
                  <div className="py-8 text-center text-sm text-muted-foreground">{t("products.analytics.revenueEmpty")}</div>
                ) : (
                  <LineChart
                    data={revenueData}
                    xAxisKey="month"
                    lines={
                      Object.keys(revenueData[0] || {})
                            .filter(k => k !== "month" && k !== "actual")
                            .map((key, i) => ({ key, name: key, color: CATEGORY_COLORS[i % CATEGORY_COLORS.length] }))
                    }
                    height={400}
                  />
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>);
}
