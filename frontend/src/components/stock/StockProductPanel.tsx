
import { Fragment } from "react";
import type { StockMouvement } from "@/types/types";
import { Search, ChevronDown, ChevronRight } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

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
export function StockProductPanel({ expandedRows, exportProductsCSV, rows, formatCustomDate, formatMvtType, isLoading, mouvementsByProduct, mouvementStatsByProduct, searchTerm, setSearchTerm, setShowImportModal, toggleRow }: Props) {
  return (<TabsContent value="list">
              <Card>
                <CardHeader>
                  <CardTitle>Tous les produits</CardTitle>
                  <CardDescription>Ouvrez le détail d’un produit pour afficher ses mouvements.</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="mb-4 flex flex-wrap items-center gap-3">
                    <div className="relative min-w-0 flex-[1_1_220px]">
                      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input aria-label="Rechercher un produit avec des mouvements" placeholder="Nom du produit" value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)} className="pl-10" />
                    </div>
                    <Button variant="outline" className="gap-2" onClick={() => setShowImportModal(true)}>Importer</Button>
                    <Button variant="outline" className="gap-2" onClick={exportProductsCSV}>Exporter</Button>
                  </div>

                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-8" />
                          <TableHead>Produit</TableHead>
                          <TableHead>Nb Entrée</TableHead>
                          <TableHead>Nb Sortie</TableHead>
                          <TableHead>Dernier mvt</TableHead>
                          <TableHead>Date (dernier mvt)</TableHead>
                          <TableHead>Variantes</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {isLoading ? (
                          <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground">Chargement des produits...</TableCell></TableRow>
                        ) : rows.length === 0 ? (
                          <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground">Aucun produit disponible</TableCell></TableRow>
                        ) : (
                          rows.map((produit) => {
                            const mvtStats = mouvementStatsByProduct[produit.id] ?? null
                            const mouvements = mouvementsByProduct[produit.id] ?? []
                            const isExpanded = expandedRows.has(produit.id)

                            return (
                              <Fragment key={produit.id}>
                                <TableRow
                                  className="cursor-pointer hover:bg-muted/50 transition-colors"
                                  onClick={() => toggleRow(produit.id)}>
                                  <TableCell className="w-10 pr-0">
                                    <Button variant="ghost" size="icon" className="size-9" aria-label={`Mouvements : ${produit.name}`} aria-expanded={isExpanded} onClick={event => { event.stopPropagation(); toggleRow(produit.id) }}>
                                      {isExpanded ? <ChevronDown /> : <ChevronRight />}
                                    </Button>
                                  </TableCell>
                                  <TableCell><p className="font-medium">{produit.name}</p></TableCell>
                                  <TableCell>
                                    {mvtStats ? <span className="text-green-600 font-medium">+{mvtStats.nbEntree}</span> : <span className="text-muted-foreground">—</span>}
                                  </TableCell>
                                  <TableCell>
                                    {mvtStats ? <span className="text-red-500 font-medium">-{mvtStats.nbSortie}</span> : <span className="text-muted-foreground">—</span>}
                                  </TableCell>
                                  <TableCell>
                                    {mvtStats?.dernierMvt
                                      ? <Badge variant={mvtStats.dernierMvt === "IN" || mvtStats.dernierMvt === "RETURN" ? "success" : mvtStats.dernierMvt === "OUT" || mvtStats.dernierMvt === "SCRAP" ? "destructive" : "secondary"}>
                                          {formatMvtType(mvtStats.dernierMvt)}
                                        </Badge>
                                      : <span className="text-muted-foreground">—</span>}
                                  </TableCell>
                                  <TableCell>
                                    {mvtStats?.dateDernierMvt ? formatCustomDate(mvtStats.dateDernierMvt) : <span className="text-muted-foreground">—</span>}
                                  </TableCell>
                                  <TableCell>{produit.variants.length > 0 ? produit.variants.join(", ") : <span className="text-muted-foreground">—</span>}</TableCell>
                                </TableRow>

                                {isExpanded && (
                                  mouvements.length === 0 ? (
                                    <TableRow key={`empty-${produit.id}`} className="bg-muted/20">
                                      <TableCell colSpan={7} className="py-2 text-sm text-muted-foreground italic">
                                        Aucun mouvement enregistré pour ce produit.
                                      </TableCell>
                                    </TableRow>
                                  ) : mouvements.map((mvt) => {
                                    const rawQty = Number(mvt.quantity) || 0
                                    // Un ajustement est signé : positif = entrée, négatif = sortie.
                                    const isAdjustment = mvt.movement_type === "ADJUSTMENT"
                                    const isIN  = mvt.movement_type === "IN"  || mvt.movement_type === "RETURN" || (isAdjustment && rawQty > 0)
                                    const isOUT = mvt.movement_type === "OUT" || mvt.movement_type === "SCRAP" || (isAdjustment && rawQty < 0)
                                    const qty   = Math.abs(rawQty)
                                    const auteur = mvt.utilisateur_nom ? `${mvt.utilisateur_nom.first_name} ${mvt.utilisateur_nom.last_name}`.trim() : null
                                    const raison = mvt.reason || auteur || "—"
                                    return (
                                      <TableRow key={`mvt-${produit.id}-${mvt.id}`} className="bg-muted/20 hover:bg-muted/30">
                                        <TableCell /><TableCell />
                                        <TableCell>{isIN ? <span className="text-green-600 font-medium text-sm">+{qty}</span> : <span className="text-muted-foreground text-sm">—</span>}</TableCell>
                                        <TableCell>{isOUT ? <span className="text-red-500 font-medium text-sm">-{qty}</span> : <span className="text-muted-foreground text-sm">—</span>}</TableCell>
                                        <TableCell>
                                          <Badge variant={isIN ? "success" : isOUT ? "destructive" : "secondary"}>
                                            {formatMvtType(mvt.movement_type)}
                                          </Badge>
                                        </TableCell>
                                        <TableCell className="text-sm text-muted-foreground">{formatCustomDate(mvt.timestamp)}</TableCell>
                                        <TableCell className="text-sm text-muted-foreground">{raison}</TableCell>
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
                  <div className="mt-4">
                    <p className="text-sm text-muted-foreground">{rows.length} produit(s) avec mouvement(s) affiché(s)</p>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>);
}
