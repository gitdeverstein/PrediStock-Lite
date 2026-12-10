
import { AlertTriangle, Search, RefreshCw, ChevronRight, ChevronLeft, Download } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select'

interface Props {
  exportMovementsCSV: () => void;
  fetchStockMouvements: (type?: string | undefined) => Promise<void>;
  filteredMovements: import("@/types/types").StockMouvement[];
  formatMvtType: (type: string | null) => string;
  getHistoryVisiblePages: () => number[];
  goToHistoryPage: (page: number) => void;
  historyPage: number;
  historyTotalPages: number;
  isloadingexport: boolean;
  mouvementSearchTerm: string;
  pagedMovements: import("@/types/types").StockMouvement[];
  PDVs: import("@/types/types").PDV[];
  resolveProductName: (mouvement: import("@/types/types").StockMouvement, PDVs: import("@/types/types").PDV[]) => string;
  setMouvementSearchTerm: React.Dispatch<React.SetStateAction<string>>;
  stockMouvementsError: string | null;
  stockMouvementsLoading: boolean;
}
export function StockHistoryPanel({ exportMovementsCSV, fetchStockMouvements, filteredMovements, formatMvtType, getHistoryVisiblePages, goToHistoryPage, historyPage, historyTotalPages, isloadingexport, mouvementSearchTerm, pagedMovements, PDVs, resolveProductName, setMouvementSearchTerm, stockMouvementsError, stockMouvementsLoading }: Props) {
  return (<TabsContent value="historique">
              <Card>
                <CardHeader>
                  <CardTitle>Historique des Mouvements de Stock</CardTitle>
                  <CardDescription>Historique complet des entrées et sorties de stock</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 mb-6">
                    <div className="flex flex-1 flex-col md:flex-row items-center gap-4 w-full">
                      <div className="relative flex-1 w-full max-w-md">
                        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input aria-label="Rechercher dans l’historique des mouvements" placeholder="Rechercher dans l’historique…" className="pl-10 bg-muted/30 border-muted"
                          value={mouvementSearchTerm} onChange={(e) => setMouvementSearchTerm(e.target.value)} />
                      </div>
                      <Select onValueChange={(value: string) => fetchStockMouvements(value)}>
                  <SelectTrigger aria-label="Type de mouvement" className="w-full md:w-[200px] bg-muted/30 border-muted">
                          <SelectValue placeholder="Type de mouvement" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="tout">Tous les mouvements</SelectItem>
                          <SelectItem value="IN">Entrées de stock</SelectItem>
                          <SelectItem value="OUT">Sorties de stock</SelectItem>
                          <SelectItem value="ADJUSTMENT">Ajustements</SelectItem>
                          <SelectItem value="RETURN">Retours</SelectItem>
                          <SelectItem value="SCRAP">Rebuts</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <Button variant="outline"
                      className="gap-2 text-white bg-primary hover:bg-primary/90 border-none transition-all duration-300 shadow-sm"
                      onClick={exportMovementsCSV} disabled={isloadingexport}>
                      <Download className="h-4 w-4" />Exporter
                    </Button>
                  </div>

                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Date</TableHead><TableHead>Produit</TableHead><TableHead>Type</TableHead>
                          <TableHead>Quantité</TableHead><TableHead>Référence</TableHead><TableHead>Raison</TableHead><TableHead>Auteur</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {stockMouvementsLoading ? (
                          <TableRow>
                            <TableCell colSpan={7} className="text-center py-12 text-muted-foreground">
                              <div className="flex flex-col items-center gap-2">
                                <RefreshCw className="h-8 w-8 animate-spin opacity-20" />
                                <p>Chargement des mouvements...</p>
                              </div>
                            </TableCell>
                          </TableRow>
                        ) : stockMouvementsError ? (
                          <TableRow>
                            <TableCell colSpan={7} className="text-center py-12 text-muted-foreground">
                              <div className="flex flex-col items-center gap-2">
                                <AlertTriangle className="h-8 w-8 text-destructive opacity-50" />
                                <p>Aucun mouvement de stock trouvé</p>
                                <p className="text-xs opacity-50">({stockMouvementsError})</p>
                              </div>
                            </TableCell>
                          </TableRow>
                        ) : filteredMovements.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={7} className="text-center text-muted-foreground py-12">
                              <div className="flex flex-col items-center gap-2">
                                <Search className="h-8 w-8 opacity-20" />
                                <p>Aucun mouvement de stock trouvé</p>
                              </div>
                            </TableCell>
                          </TableRow>
                        ) : pagedMovements.map((mouvement, index) => (
                          <TableRow key={mouvement.id ?? `mouvement-${index}`}>
                            <TableCell className="text-sm">
                              {new Date(mouvement.timestamp).toLocaleDateString()} {new Date(mouvement.timestamp).toLocaleTimeString()}
                            </TableCell>
                            <TableCell><div className="font-medium">{resolveProductName(mouvement, PDVs)}</div></TableCell>
                            <TableCell>
                              <Badge variant={mouvement.movement_type === "IN" ? "success" : mouvement.movement_type === "OUT" ? "destructive" : mouvement.movement_type === "ADJUSTMENT" ? "warning" : "secondary"}>
                                {formatMvtType(mouvement.movement_type)}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <span className={mouvement.movement_type === "OUT" || mouvement.movement_type === "SCRAP" ? "text-red-500 font-medium" : "text-green-600 font-medium"}>
                                {mouvement.movement_type === "OUT" || mouvement.movement_type === "SCRAP" ? "-" : "+"}{mouvement.quantity}
                              </span>
                            </TableCell>
                            <TableCell className="text-sm">{mouvement.reference || "—"}</TableCell>
                            <TableCell className="text-sm text-muted-foreground">{mouvement.reason || "—"}</TableCell>
                            <TableCell className="text-sm text-muted-foreground">
                              {mouvement.utilisateur_nom ? `${mouvement.utilisateur_nom.first_name} ${mouvement.utilisateur_nom.last_name}` : "—"}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>

                  {/* ── Pagination Historique ── */}
                  <div className="flex items-center justify-between pt-4 border-t mt-2">
                    <p className="text-sm text-muted-foreground">
                      Page <span className="font-medium text-foreground">{historyPage}</span> sur{" "}
                      <span className="font-medium text-foreground">{Math.max(historyTotalPages, 1)}</span>
                      {" "}· {filteredMovements.length} mouvement(s)
                    </p>
                    {historyTotalPages > 1 && (
                      <div className="flex items-center gap-1">
                        <Button variant="outline" size="sm" onClick={() => goToHistoryPage(historyPage - 1)}
                          disabled={historyPage === 1} className="h-8 w-8 p-0" aria-label="Page précédente">
                          <ChevronLeft className="h-4 w-4" />
                        </Button>

                        {getHistoryVisiblePages()[0] > 1 && (
                          <>
                            <Button variant="outline" size="sm" onClick={() => goToHistoryPage(1)} className="h-8 w-8 p-0 text-xs">1</Button>
                            {getHistoryVisiblePages()[0] > 2 && <span className="px-1 text-muted-foreground text-sm">…</span>}
                          </>
                        )}

                        {getHistoryVisiblePages().map(page => (
                          <Button key={page} variant={page === historyPage ? "default" : "outline"} size="sm"
                            onClick={() => goToHistoryPage(page)} className="h-8 w-8 p-0 text-xs"
                            aria-current={page === historyPage ? "page" : undefined}>
                            {page}
                          </Button>
                        ))}

                        {getHistoryVisiblePages()[getHistoryVisiblePages().length - 1] < historyTotalPages && (
                          <>
                            {getHistoryVisiblePages()[getHistoryVisiblePages().length - 1] < historyTotalPages - 1 && (
                              <span className="px-1 text-muted-foreground text-sm">…</span>
                            )}
                            <Button variant="outline" size="sm" onClick={() => goToHistoryPage(historyTotalPages)} className="h-8 w-8 p-0 text-xs">{historyTotalPages}</Button>
                          </>
                        )}

                        <Button variant="outline" size="sm" onClick={() => goToHistoryPage(historyPage + 1)}
                          disabled={historyPage === historyTotalPages} className="h-8 w-8 p-0" aria-label="Page suivante">
                          <ChevronRight className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>);
}
