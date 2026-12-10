
import { Search, RefreshCw, ChevronRight, ChevronLeft } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

import { Input } from "@/components/ui/input"
import { TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { Product } from "@/hooks/useProducts"

type AlertProduct = Product & { status: string };

interface Props {
  alertItems: AlertProduct[];
  alertLoading: boolean;
  alertError: boolean;
  onRetry: () => void;
  alertSearchTerm: string;
  currentPage: number;
  getStatusBadge: (status: string) => import("react/jsx-runtime").JSX.Element;
  getVisiblePages: () => number[];
  goToPage: (page: number) => void;
  pagedAlertItems: AlertProduct[];
  setAlertSearchTerm: React.Dispatch<React.SetStateAction<string>>;
  totalPages: number;
}
export function StockAlertsPanel({ alertItems, alertLoading, alertError, onRetry, alertSearchTerm, currentPage, getStatusBadge, getVisiblePages, goToPage, pagedAlertItems, setAlertSearchTerm, totalPages }: Props) {
  return (<TabsContent value="alerts">
          <Card>
            <CardHeader>
              <CardTitle>Alertes de Stock Bas</CardTitle>
              <CardDescription>
                Produits en rupture, critiques (≤25% du seuil) ou en stock faible (25–50%).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="relative mb-4 max-w-sm">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input aria-label="Rechercher dans les alertes de stock" placeholder="Nom du produit" value={alertSearchTerm}
                  onChange={(e) => setAlertSearchTerm(e.target.value)} className="pl-10" />
              </div>
              <div className="rounded-md border">
                <Table className="ops-stock-table">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Produit</TableHead>
                      <TableHead>Stock Actuel</TableHead>
                      <TableHead className="hidden md:table-cell">Seuil</TableHead>
                      <TableHead className="hidden md:table-cell">% du seuil</TableHead>
                      <TableHead>Statut</TableHead>
                      <TableHead className="hidden md:table-cell">Action suggérée</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {alertLoading ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                          <div className="flex flex-col items-center gap-2">
                            <RefreshCw className="h-6 w-6 animate-spin opacity-30" />
                            <p>Chargement des alertes...</p>
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : alertError ? (
                      <TableRow><TableCell colSpan={6} className="py-8 text-center"><p role="alert">Impossible de charger les alertes.</p><Button className="mt-3" variant="outline" onClick={onRetry}>Réessayer</Button></TableCell></TableRow>
                    ) : alertItems.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                          Aucun produit en rupture, critique ou en stock faible.
                        </TableCell>
                      </TableRow>
                    ) : pagedAlertItems.map((item) => {
                      const threshold = Number(item.stock_threshold) || 0
                      const pct = threshold > 0 ? ((item.current_stock / threshold) * 100).toFixed(0) : "—"
                      return (
                        <TableRow key={item.id}>
                          <TableCell className="font-medium">{item.name}</TableCell>
                          <TableCell className="tabular-nums">{item.current_stock}</TableCell>
                          <TableCell className="hidden tabular-nums md:table-cell">{threshold} unités</TableCell>
                          <TableCell className="hidden md:table-cell">
                            <span className={item.status === "critical" || item.status === "rupture" ? "text-red-500 font-medium" : item.status === "warning" ? "text-orange-500 font-medium" : "text-yellow-600 font-medium"}>
                              {pct === "—" ? pct : `${pct}%`}
                            </span>
                          </TableCell>
                          <TableCell>{getStatusBadge(item.status)}</TableCell>
                          <TableCell className="hidden md:table-cell">
                            <span className="text-sm text-muted-foreground">
                              {item.current_stock === 0
                                ? `Commander au moins ${threshold} unités`
                                : `Commander ${threshold - item.current_stock + Math.ceil(threshold * 0.5)} unités`}
                            </span>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>

              {/* ── Pagination ── */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-4 border-t mt-2">
                  <p className="text-sm text-muted-foreground">
                    Page <span className="font-medium text-foreground">{currentPage}</span> sur{" "}
                    <span className="font-medium text-foreground">{totalPages}</span>
                    {" "}· {alertItems.length} produits
                  </p>
                  <div className="flex items-center gap-1">
                    <Button variant="outline" size="sm" onClick={() => goToPage(currentPage - 1)}
                      disabled={currentPage === 1} className="h-8 w-8 p-0" aria-label="Page précédente">
                      <ChevronLeft className="h-4 w-4" />
                    </Button>

                    {getVisiblePages()[0] > 1 && (
                      <>
                        <Button variant="outline" size="sm" onClick={() => goToPage(1)} className="h-8 w-8 p-0 text-xs">1</Button>
                        {getVisiblePages()[0] > 2 && <span className="px-1 text-muted-foreground text-sm">…</span>}
                      </>
                    )}

                    {getVisiblePages().map(page => (
                      <Button key={page} variant={page === currentPage ? "default" : "outline"} size="sm"
                        onClick={() => goToPage(page)} className="h-8 w-8 p-0 text-xs"
                        aria-current={page === currentPage ? "page" : undefined}>
                        {page}
                      </Button>
                    ))}

                    {getVisiblePages()[getVisiblePages().length - 1] < totalPages && (
                      <>
                        {getVisiblePages()[getVisiblePages().length - 1] < totalPages - 1 && (
                          <span className="px-1 text-muted-foreground text-sm">…</span>
                        )}
                        <Button variant="outline" size="sm" onClick={() => goToPage(totalPages)} className="h-8 w-8 p-0 text-xs">{totalPages}</Button>
                      </>
                    )}

                    <Button variant="outline" size="sm" onClick={() => goToPage(currentPage + 1)}
                      disabled={currentPage === totalPages} className="h-8 w-8 p-0" aria-label="Page suivante">
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}

              {alertItems.length > 0 && (
                <p className="text-sm text-muted-foreground mt-3">
                  {alertItems.length} produit(s) — {alertItems.filter(i => i.status === "rupture").length} rupture · {alertItems.filter(i => i.status === "critical").length} critique · {alertItems.filter(i => i.status === "warning").length} faible · {alertItems.filter(i => i.status === "low").length} à surveiller
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>);
}
