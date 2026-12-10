import { useTranslation } from "react-i18next"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { TabsContent } from "@/components/ui/tabs"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { LineChart } from "@/components/charts/LineChart"
import { BarChart } from "@/components/charts/BarChart"
import type { Category, PDV } from "@/types/types"
import type { Product } from "@/hooks/useProducts"

/** Libellé renvoyé par l'API pour les produits sans catégorie : sert de clé de rapprochement, pas d'affichage. */
const NO_CATEGORY = "Sans catégorie"

interface Props {
  categories: Category[];
  categoryStockData: { name: string; stock: number; }[];
  formatCurrency: (value: number) => string;
  PDVs: PDV[];
  products: Product[];
  stockTrendData: { month: string; stock: number; }[];
}

export function StockLevelsPanel({ categories, categoryStockData, formatCurrency, PDVs, products, stockTrendData }: Props) {
  const { t } = useTranslation()
  return (<TabsContent value="levels">
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>{t("stock.levels.trendTitle")}</CardTitle>
          <CardDescription>{t("stock.levels.trendDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          {stockTrendData.length > 0
            ? <LineChart data={stockTrendData} xAxisKey="month" lines={[{ key: "stock", name: t("stock.levels.trendSeries"), color: "var(--md-primary)" }]} />
            : <p className="flex h-48 items-center justify-center text-sm text-muted-foreground">{t("stock.levels.trendEmpty")}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("stock.levels.categoryTitle")}</CardTitle>
          <CardDescription>{t("stock.levels.categoryDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          {categoryStockData.length > 0
            ? <BarChart data={categoryStockData} xAxisKey="name" bars={[{ key: "stock", name: t("stock.levels.categorySeries"), color: "var(--md-primary)" }]} height={300} />
            : <p className="flex h-48 items-center justify-center text-sm text-muted-foreground">{t("stock.levels.categoryEmpty")}</p>}
        </CardContent>
      </Card>
    </div>

    {categoryStockData.length > 0 && (
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>{t("stock.levels.detailTitle")}</CardTitle>
          <CardDescription>{t("stock.levels.detailDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{t("stock.levels.columns.category")}</TableHead>
                <TableHead scope="col" className="text-right">{t("stock.levels.columns.stock")}</TableHead>
                <TableHead scope="col" className="text-right">{t("stock.levels.columns.products")}</TableHead>
                <TableHead scope="col" className="text-right">{t("stock.levels.columns.value")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {categoryStockData.map((cat, index) => {
                const catPDVs = PDVs.filter((pdv) => {
                  const cid = pdv.infos?.category ?? null
                  const catName = cid !== null
                    ? (categories.find(c => String(c.id) === String(cid))?.name || NO_CATEGORY)
                    : NO_CATEGORY
                  return catName === cat.name
                })
                const valeur = catPDVs.reduce((sum: number, pdv) => {
                  const product = products.find(p => p.id === pdv.infos?.id)
                  return sum + (product ? parseFloat(product.price) || 0 : 0) * (Number(pdv.nombre) || 0)
                }, 0)
                return (
                  <TableRow key={`cat-${cat.name}-${index}`}>
                    <TableCell className="font-medium">{cat.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{t("stock.units", { count: cat.stock, value: cat.stock.toLocaleString() })}</TableCell>
                    <TableCell className="text-right tabular-nums">{t("stock.levels.products", { count: catPDVs.length })}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrency(valeur)}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    )}
  </TabsContent>);
}
