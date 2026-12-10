import { Fragment } from "react"
import { useTranslation } from "react-i18next"
import type { StockMouvement } from "@/types/types"
import { ChevronDown, ChevronRight, Download, LoaderCircle, Upload } from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { TabsContent } from "@/components/ui/tabs"
import { Button } from "@/components/ui/button"
import { SearchBar } from "@/components/ui/search-bar"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { movementDirection, movementTone } from "./movement"

/** Une ligne du tableau : un produit, ses totaux de mouvements et ses variantes. */
export interface MovementProductRow {
  id: number;
  name: string;
  stock: number;
  createdAt: string | null;
  variants: string[];
}

interface Props {
  expandedRows: Set<number>;
  exportProductsCSV: () => void;
  rows: MovementProductRow[];
  formatCustomDate: (dateString: string) => string;
  formatMvtType: (type: string | null) => string;
  isLoading: boolean;
  mouvementsByProduct: Record<number, StockMouvement[]>;
  mouvementStatsByProduct: Record<number, { nbEntree: number; nbSortie: number; dernierMvt: string | null; dateDernierMvt: string | null; }>;
  searchTerm: string;
  setSearchTerm: React.Dispatch<React.SetStateAction<string>>;
  setShowImportModal: React.Dispatch<React.SetStateAction<boolean>>;
  toggleRow: (id: number) => void;
}

const empty = <span className="text-muted-foreground">—</span>

export function StockProductPanel({ expandedRows, exportProductsCSV, rows, formatCustomDate, formatMvtType, isLoading, mouvementsByProduct, mouvementStatsByProduct, searchTerm, setSearchTerm, setShowImportModal, toggleRow }: Props) {
  const { t } = useTranslation()
  return (<TabsContent value="list">
    <Card>
      <CardHeader>
        <CardTitle>{t("stock.movementList.title")}</CardTitle>
        <CardDescription>{t("stock.movementList.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <SearchBar label={t("stock.movementList.search")} placeholder={t("stock.movementList.searchPlaceholder")}
            value={searchTerm} onValueChange={setSearchTerm} className="min-w-0 flex-[1_1_240px] md:max-w-md" />
          <div className="flex gap-2 sm:ml-auto">
            <Button variant="outlined" onClick={() => setShowImportModal(true)}><Upload />{t("stock.movementList.import")}</Button>
            <Button variant="outlined" onClick={exportProductsCSV}><Download />{t("stock.movementList.export")}</Button>
          </div>
        </div>

        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{t("stock.movementList.columns.product")}</TableHead>
                <TableHead scope="col" className="text-right">{t("stock.movementList.columns.in")}</TableHead>
                <TableHead scope="col" className="text-right">{t("stock.movementList.columns.out")}</TableHead>
                <TableHead scope="col" className="hidden sm:table-cell">{t("stock.movementList.columns.last")}</TableHead>
                <TableHead scope="col" className="hidden md:table-cell">{t("stock.movementList.columns.lastDate")}</TableHead>
                <TableHead scope="col" className="hidden lg:table-cell">{t("stock.movementList.columns.variants")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                  <p role="status" className="inline-flex items-center gap-2"><LoaderCircle className="h-4 w-4 animate-spin" />{t("stock.movementList.loading")}</p>
                </TableCell></TableRow>
              ) : rows.length === 0 ? (
                <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">{t("stock.movementList.empty")}</TableCell></TableRow>
              ) : (
                rows.map((produit) => {
                  const mvtStats = mouvementStatsByProduct[produit.id] ?? null
                  const mouvements = mouvementsByProduct[produit.id] ?? []
                  const isExpanded = expandedRows.has(produit.id)

                  return (
                    <Fragment key={produit.id}>
                      <TableRow className="cursor-pointer" onClick={() => toggleRow(produit.id)}>
                        <TableCell className="pl-1">
                          <div className="flex items-center gap-1">
                            <Button variant="text" size="icon" className="size-9 shrink-0" aria-label={t("stock.movementList.toggle", { name: produit.name })} aria-expanded={isExpanded} onClick={event => { event.stopPropagation(); toggleRow(produit.id) }}>
                              {isExpanded ? <ChevronDown /> : <ChevronRight />}
                            </Button>
                            <span className="font-medium">{produit.name}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-right">{mvtStats ? <span className="ops-delta" data-direction="in">+{mvtStats.nbEntree}</span> : empty}</TableCell>
                        <TableCell className="text-right">{mvtStats ? <span className="ops-delta" data-direction="out">−{mvtStats.nbSortie}</span> : empty}</TableCell>
                        <TableCell className="hidden sm:table-cell">
                          {mvtStats?.dernierMvt
                            ? <span className="ops-pill" data-tone={movementTone(mvtStats.dernierMvt)}>{formatMvtType(mvtStats.dernierMvt)}</span>
                            : empty}
                        </TableCell>
                        <TableCell className="hidden whitespace-nowrap tabular-nums md:table-cell">{mvtStats?.dateDernierMvt ? formatCustomDate(mvtStats.dateDernierMvt) : empty}</TableCell>
                        <TableCell className="hidden lg:table-cell">{produit.variants.length > 0 ? produit.variants.join(", ") : empty}</TableCell>
                      </TableRow>

                      {isExpanded && (
                        mouvements.length === 0 ? (
                          <TableRow className="bg-(--md-surface-container-low)">
                            <TableCell colSpan={6} className="py-2 text-sm text-muted-foreground">{t("stock.movementList.noMovement")}</TableCell>
                          </TableRow>
                        ) : mouvements.map((mvt) => {
                          const rawQty = Number(mvt.quantity) || 0
                          const direction = movementDirection(mvt.movement_type, rawQty)
                          const qty = Math.abs(rawQty)
                          const auteur = mvt.utilisateur_nom ? `${mvt.utilisateur_nom.first_name} ${mvt.utilisateur_nom.last_name}`.trim() : null
                          const raison = mvt.reason || auteur || "—"
                          return (
                            <TableRow key={`mvt-${produit.id}-${mvt.id}`} className="bg-(--md-surface-container-low) text-sm">
                              <TableCell className="pl-11"><span className="sm:hidden"><span className="ops-pill" data-tone={movementTone(mvt.movement_type)}>{formatMvtType(mvt.movement_type)}</span></span></TableCell>
                              <TableCell className="text-right">{direction === "in" ? <span className="ops-delta" data-direction="in">+{qty}</span> : empty}</TableCell>
                              <TableCell className="text-right">{direction === "out" ? <span className="ops-delta" data-direction="out">−{qty}</span> : empty}</TableCell>
                              <TableCell className="hidden sm:table-cell"><span className="ops-pill" data-tone={movementTone(mvt.movement_type)}>{formatMvtType(mvt.movement_type)}</span></TableCell>
                              <TableCell className="hidden whitespace-nowrap tabular-nums text-muted-foreground md:table-cell">{formatCustomDate(mvt.timestamp)}</TableCell>
                              <TableCell className="hidden text-muted-foreground lg:table-cell">{raison}</TableCell>
                            </TableRow>
                          )
                        })
                      )}
                    </Fragment>
                  )
                })
              )}
            </TableBody>
          </Table>
        </div>
        <p className="mt-4 text-sm text-muted-foreground">{t("stock.movementList.count", { count: rows.length })}</p>
      </CardContent>
    </Card>
  </TabsContent>);
}
