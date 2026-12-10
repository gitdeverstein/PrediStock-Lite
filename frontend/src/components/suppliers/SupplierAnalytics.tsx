import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { SearchBar } from "@/components/ui/search-bar"
import { BarChart } from "@/components/charts/BarChart"
import type { SupplierLike } from "@/types/suppliers"

interface SupplierAnalyticsProps {
  suppliers: SupplierLike[]
  search: string
  onSearch: (v: string) => void
}

export function SupplierAnalytics({ suppliers, search, onSearch }: SupplierAnalyticsProps) {
  const { t } = useTranslation()
  const filtered = useMemo(() => {
    const term = search.toLowerCase()
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(term) ||
        s.email.toLowerCase().includes(term) ||
        s.phone.includes(search)
    )
  }, [suppliers, search])

  const leadTimeData = filtered.map((s) => ({ name: s.name, leadTime: s.leadTime }))
  const orderRangeData = filtered.map((s) => ({
    name: s.name,
    minOrderQuantity: s.minOrderQuantity,
    maxOrderQuantity: s.maxOrderQuantity,
  }))

  return (
    <div className="space-y-6">
      <SearchBar label={t("suppliers.analytics.search")} placeholder={t("suppliers.analytics.searchPlaceholder")}
        value={search} onValueChange={onSearch} className="w-full md:w-80" />

      {filtered.length === 0 ? (
        <p className="ops-surface px-4 py-10 text-center text-muted-foreground">{t("suppliers.analytics.empty")}</p>
      ) : (
        <div className="grid gap-6 xl:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>{t("suppliers.analytics.leadTimeTitle")}</CardTitle>
            </CardHeader>
            <CardContent>
              <BarChart
                data={leadTimeData}
                xAxisKey="name"
                bars={[{ key: "leadTime", name: t("suppliers.analytics.leadTimeSeries"), color: "var(--md-primary)" }]}
                height={320}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("suppliers.analytics.orderRangeTitle")}</CardTitle>
            </CardHeader>
            <CardContent>
              <BarChart
                data={orderRangeData}
                xAxisKey="name"
                bars={[
                  { key: "minOrderQuantity", name: t("suppliers.analytics.min"), color: "var(--md-outline)" },
                  { key: "maxOrderQuantity", name: t("suppliers.analytics.max"), color: "var(--md-primary)" },
                ]}
                height={320}
              />
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
