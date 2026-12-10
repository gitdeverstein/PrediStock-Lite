import { Trans, useTranslation } from "react-i18next"
import { Download, LoaderCircle } from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { TabsContent } from "@/components/ui/tabs"
import { Button } from "@/components/ui/button"
import { SearchBar } from "@/components/ui/search-bar"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select"
import { PageControls } from "@/components/operations/OperationsUI"
import type { StockMouvement } from "@/types/types"
import { movementDirection, movementTone } from "./movement"

const FILTER_TYPES = ["IN", "OUT", "ADJUSTMENT", "RETURN", "SCRAP"] as const

interface Props {
  exportMovementsCSV: () => void;
  fetchStockMouvements: (type?: string | undefined) => Promise<void>;
  filteredMovements: StockMouvement[];
  formatMvtType: (type: string | null) => string;
  goToHistoryPage: (page: number) => void;
  historyPage: number;
  historyTotalPages: number;
  isloadingexport: boolean;
  mouvementSearchTerm: string;
  pagedMovements: StockMouvement[];
  productName: (mouvement: StockMouvement) => string;
  setMouvementSearchTerm: React.Dispatch<React.SetStateAction<string>>;
  stockMouvementsError: string | null;
  stockMouvementsLoading: boolean;
}

export function StockHistoryPanel({ exportMovementsCSV, fetchStockMouvements, filteredMovements, formatMvtType, goToHistoryPage, historyPage, historyTotalPages, isloadingexport, mouvementSearchTerm, pagedMovements, productName, setMouvementSearchTerm, stockMouvementsError, stockMouvementsLoading }: Props) {
  const { t } = useTranslation()
  const total = Math.max(historyTotalPages, 1)
  return (<TabsContent value="historique">
    <Card>
      <CardHeader>
        <CardTitle>{t("stock.history.title")}</CardTitle>
        <CardDescription>{t("stock.history.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <SearchBar label={t("stock.history.search")} placeholder={t("stock.history.searchPlaceholder")}
            value={mouvementSearchTerm} onValueChange={setMouvementSearchTerm} className="min-w-0 flex-[1_1_240px] md:max-w-md" />
          <Select onValueChange={(value: string) => fetchStockMouvements(value)}>
            <SelectTrigger aria-label={t("stock.history.type")} className="w-full sm:w-[200px]">
              <SelectValue placeholder={t("stock.history.type")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tout">{t("stock.history.types.all")}</SelectItem>
              {FILTER_TYPES.map(type => <SelectItem key={type} value={type}>{t(`stock.history.types.${type}`)}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button variant="outlined" className="sm:ml-auto" onClick={exportMovementsCSV} disabled={isloadingexport}>
            <Download />{t("stock.history.export")}
          </Button>
        </div>

        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{t("stock.history.columns.date")}</TableHead>
                <TableHead scope="col">{t("stock.history.columns.product")}</TableHead>
                <TableHead scope="col">{t("stock.history.columns.type")}</TableHead>
                <TableHead scope="col" className="text-right">{t("stock.history.columns.quantity")}</TableHead>
                <TableHead scope="col" className="hidden md:table-cell">{t("stock.history.columns.reference")}</TableHead>
                <TableHead scope="col" className="hidden lg:table-cell">{t("stock.history.columns.reason")}</TableHead>
                <TableHead scope="col" className="hidden lg:table-cell">{t("stock.history.columns.author")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stockMouvementsLoading ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-12 text-center text-muted-foreground">
                    <p role="status" className="inline-flex items-center gap-2"><LoaderCircle className="h-4 w-4 animate-spin" />{t("stock.history.loading")}</p>
                  </TableCell>
                </TableRow>
              ) : stockMouvementsError ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-12 text-center">
                    <p role="alert">{t("stock.history.error")}</p>
                    <Button className="mt-3" variant="outlined" onClick={() => void fetchStockMouvements()}>{t("stock.retry")}</Button>
                  </TableCell>
                </TableRow>
              ) : filteredMovements.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-12 text-center text-muted-foreground">{t("stock.history.empty")}</TableCell>
                </TableRow>
              ) : pagedMovements.map((mouvement, index) => {
                const quantity = Number(mouvement.quantity) || 0
                const direction = movementDirection(mouvement.movement_type, quantity)
                const time = new Date(mouvement.timestamp)
                return (
                  <TableRow key={mouvement.id ?? `mouvement-${index}`}>
                    <TableCell className="whitespace-nowrap text-sm tabular-nums">{time.toLocaleDateString()} {time.toLocaleTimeString()}</TableCell>
                    <TableCell className="font-medium">{productName(mouvement)}</TableCell>
                    <TableCell><span className="ops-pill" data-tone={movementTone(mouvement.movement_type)}>{formatMvtType(mouvement.movement_type)}</span></TableCell>
                    <TableCell className="text-right">
                      <span className="ops-delta" data-direction={direction ?? undefined}>
                        {direction === "out" ? "−" : direction === "in" ? "+" : ""}{Math.abs(quantity)}
                      </span>
                    </TableCell>
                    <TableCell className="hidden text-sm md:table-cell">{mouvement.reference || "—"}</TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">{mouvement.reason || "—"}</TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">
                      {mouvement.utilisateur_nom ? `${mouvement.utilisateur_nom.first_name} ${mouvement.utilisateur_nom.last_name}`.trim() : "—"}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>

        <PageControls page={historyPage} totalPages={historyTotalPages} onPageChange={goToHistoryPage} label={t("stock.history.pagination")}
          summary={<Trans i18nKey="stock.history.summary" count={filteredMovements.length}
            values={{ page: historyPage, total, count: filteredMovements.length }}
            components={{ strong: <span className="font-medium text-foreground" /> }} />} />
      </CardContent>
    </Card>
  </TabsContent>);
}
