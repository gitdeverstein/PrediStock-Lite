import type { ReactNode } from "react"
import { Trans, useTranslation } from "react-i18next"
import { LoaderCircle } from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { TabsContent } from "@/components/ui/tabs"
import { Button } from "@/components/ui/button"
import { SearchBar } from "@/components/ui/search-bar"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageControls } from "@/components/operations/OperationsUI"
import type { Product } from "@/hooks/useProducts"

type AlertProduct = Product & { status: string };

interface Props {
  alertItems: AlertProduct[];
  alertLoading: boolean;
  alertError: boolean;
  onRetry: () => void;
  alertSearchTerm: string;
  currentPage: number;
  getStatusBadge: (status: string) => ReactNode;
  goToPage: (page: number) => void;
  pagedAlertItems: AlertProduct[];
  setAlertSearchTerm: React.Dispatch<React.SetStateAction<string>>;
  totalPages: number;
}

export function StockAlertsPanel({ alertItems, alertLoading, alertError, onRetry, alertSearchTerm, currentPage, getStatusBadge, goToPage, pagedAlertItems, setAlertSearchTerm, totalPages }: Props) {
  const { t } = useTranslation()
  const countOf = (status: string) => alertItems.filter(item => item.status === status).length
  return (<TabsContent value="alerts">
    <Card>
      <CardHeader>
        <CardTitle>{t("stock.alerts.title")}</CardTitle>
        <CardDescription>{t("stock.alerts.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <SearchBar label={t("stock.alerts.search")} placeholder={t("stock.alerts.searchPlaceholder")}
          value={alertSearchTerm} onValueChange={setAlertSearchTerm} className="mb-4 max-w-sm" />
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{t("stock.alerts.columns.product")}</TableHead>
                <TableHead scope="col" className="text-right">{t("stock.alerts.columns.stock")}</TableHead>
                <TableHead scope="col" className="hidden text-right md:table-cell">{t("stock.alerts.columns.threshold")}</TableHead>
                <TableHead scope="col" className="hidden text-right md:table-cell">{t("stock.alerts.columns.share")}</TableHead>
                <TableHead scope="col">{t("stock.alerts.columns.status")}</TableHead>
                <TableHead scope="col" className="hidden md:table-cell">{t("stock.alerts.columns.action")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {alertLoading ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                    <p role="status" className="inline-flex items-center gap-2"><LoaderCircle className="h-4 w-4 animate-spin" />{t("stock.alerts.loading")}</p>
                  </TableCell>
                </TableRow>
              ) : alertError ? (
                <TableRow><TableCell colSpan={6} className="py-8 text-center">
                  <p role="alert">{t("stock.alerts.error")}</p>
                  <Button className="mt-3" variant="outlined" onClick={onRetry}>{t("stock.retry")}</Button>
                </TableCell></TableRow>
              ) : alertItems.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">{t("stock.alerts.empty")}</TableCell>
                </TableRow>
              ) : pagedAlertItems.map((item) => {
                const threshold = Number(item.stock_threshold) || 0
                const pct = threshold > 0 ? ((item.current_stock / threshold) * 100).toFixed(0) : null
                const toOrder = threshold - item.current_stock + Math.ceil(threshold * 0.5)
                return (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium">{item.name}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{item.current_stock}</TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">{t("stock.units", { count: threshold, value: threshold })}</TableCell>
                    <TableCell className="hidden text-right tabular-nums md:table-cell">{pct === null ? "—" : `${pct} %`}</TableCell>
                    <TableCell>{getStatusBadge(item.status)}</TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                      {item.current_stock === 0
                        ? t("stock.alerts.orderAtLeast", { count: threshold })
                        : t("stock.alerts.order", { count: toOrder })}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>

        {alertItems.length > 0 && (
          <PageControls page={currentPage} totalPages={totalPages} onPageChange={goToPage} label={t("stock.alerts.pagination")}
            summary={<>
              <Trans i18nKey="stock.alerts.summary" count={alertItems.length}
                values={{ page: currentPage, total: Math.max(totalPages, 1), count: alertItems.length }}
                components={{ strong: <span className="font-medium text-foreground" /> }} />
              {" · "}{t("stock.alerts.breakdown", { rupture: countOf("rupture"), critical: countOf("critical"), warning: countOf("warning") })}
            </>} />
        )}
      </CardContent>
    </Card>
  </TabsContent>);
}
