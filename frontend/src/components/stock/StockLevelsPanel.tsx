

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

import { TabsContent } from "@/components/ui/tabs";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { LineChart } from "@/components/charts/LineChart"
import { BarChart } from "@/components/charts/BarChart"

interface Props {
  categories: import("@/types/types").Category[];
  categoryStockData: { name: string; stock: number; }[];
  formatCurrency: (value: number) => string;
  PDVs: import("@/types/types").PDV[];
  products: import("@/hooks/useProducts").Product[];
  stockTrendData: { month: string; stock: number; }[];
}
export function StockLevelsPanel({ categories, categoryStockData, formatCurrency, PDVs, products, stockTrendData }: Props) {
  return (<TabsContent value="levels">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>
                  Tendance des Niveaux de Stock
                  {stockTrendData.length === 0 && <span className="ml-2 text-xs font-normal text-muted-foreground italic">(aucune donnée)</span>}
                </CardTitle>
                <CardDescription>Vue historique des niveaux de stock dans le temps</CardDescription>
              </CardHeader>
              <CardContent>
                {stockTrendData.length > 0
                  ? <LineChart data={stockTrendData} xAxisKey="month" lines={[{ key: "stock", name: "Niveau de Stock", color: "rgb(67, 110, 240)" }]} />
                  : <div className="flex items-center justify-center h-48 text-muted-foreground text-sm">Aucun historique de seuil disponible</div>}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>
                  Répartition du Stock par Catégorie
                  {categoryStockData.length === 0 && <span className="ml-2 text-xs font-normal text-muted-foreground italic">(aucune donnée)</span>}
                </CardTitle>
                <CardDescription>Stock actuel (quantité) regroupé par catégorie de produit</CardDescription>
              </CardHeader>
              <CardContent>
                {categoryStockData.length > 0
                  ? <BarChart data={categoryStockData} xAxisKey="name" bars={[{ key: "stock", name: "Stock (quantité)", color: "rgb(67, 110, 240)" }]} height={300} />
                  : <div className="flex items-center justify-center h-48 text-muted-foreground text-sm">Aucune donnée de stock disponible</div>}
              </CardContent>
            </Card>
          </div>

          {categoryStockData.length > 0 && (
            <Card className="mt-6">
              <CardHeader>
                <CardTitle>Détail par Catégorie</CardTitle>
                <CardDescription>Stock total (quantité) par catégorie de produit</CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Catégorie</TableHead>
                      <TableHead>Stock total</TableHead>
                      <TableHead>Nb produits DV</TableHead>
                      <TableHead>Valeur estimée</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {categoryStockData.map((cat, index) => {
                      const catPDVs = PDVs.filter((pdv) => {
                        const cid = pdv.infos?.category ?? null
                        const catName = cid !== null
                          ? (categories.find(c => String(c.id) === String(cid))?.name || "Sans catégorie")
                          : "Sans catégorie"
                        return catName === cat.name
                      })
                      const valeur = catPDVs.reduce((sum: number, pdv) => {
                        const product = products.find(p => p.id === pdv.infos?.id)
                        return sum + (product ? parseFloat(product.price) || 0 : 0) * (Number(pdv.nombre) || 0)
                      }, 0)
                      return (
                        <TableRow key={`cat-${cat.name}-${index}`}>
                          <TableCell className="font-medium">{cat.name}</TableCell>
                          <TableCell>{cat.stock.toLocaleString()} unités</TableCell>
                          <TableCell>{catPDVs.length} produits</TableCell>
                          <TableCell>{formatCurrency(valeur)}</TableCell>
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
