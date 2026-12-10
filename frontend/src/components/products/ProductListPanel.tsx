

import { Package, Search, Edit, Eye, Trash2, Filter, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { TabsContent } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

import { StockStatusFilter } from "@/hooks/useProducts";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { RotateCcw } from "lucide-react"

import { Label } from "@/components/ui/label"
type Product = {
  id: number
  product_img: string | null
  name: string
  sku: string
  description: string
  price: string
  stock_threshold: number
  current_stock: number
  unite_mesure: string
  is_active: boolean
  created_at: string
  updated_at: string
  category: number | null
  supplier: number | null
}
interface Props {
  activeFilterCount: number;
  categories: { [key: number]: string; };
  currentPage: number;
  filterCategory: string;
  filterStatus: "all" | "en_stock" | "stock_faible" | "critique" | "rupture";
  filterUnit: string;
  getStatusBadge: (current_stock: number, threshold: number) => import("react/jsx-runtime").JSX.Element;
  getVisiblePages: () => number[];
  handleDeleteClick: (product: Product) => void;
  handleEditProduct: (product: Product) => void;
  handleExportCSV: () => Promise<void>;
  handleResetFilters: () => void;
  handleViewDetails: (id: string) => void | Promise<void>;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  products: import("@/hooks/useProducts").Product[];
  searchTerm: string;
  setCurrentPage: React.Dispatch<React.SetStateAction<number>>;
  setFilterCategory: React.Dispatch<React.SetStateAction<string>>;
  setFilterStatus: React.Dispatch<React.SetStateAction<import("@/hooks/useProducts").StockStatusFilter>>;
  setFilterUnit: React.Dispatch<React.SetStateAction<string>>;
  setSearchTerm: React.Dispatch<React.SetStateAction<string>>;
  setShowImportModal: React.Dispatch<React.SetStateAction<boolean>>;
  statusLabel: Record<import("@/hooks/useProducts").StockStatusFilter, string>;
  totalCount: number;
  totalPages: number;
}
export function ProductListPanel({ activeFilterCount, categories, currentPage, filterCategory, filterStatus, filterUnit, getStatusBadge, getVisiblePages, handleDeleteClick, handleEditProduct, handleExportCSV, handleResetFilters, handleViewDetails, hasNextPage, hasPreviousPage, products, searchTerm, setCurrentPage, setFilterCategory, setFilterStatus, setFilterUnit, setSearchTerm, setShowImportModal, statusLabel, totalCount, totalPages }: Props) {
  return (<TabsContent value="inventory">
          <Card>
            <CardHeader>
              <CardTitle>Liste des Produits</CardTitle>
              <CardDescription>Gérez votre inventaire et visualisez les niveaux de stock</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
                <div className="relative w-full sm:w-auto flex-1">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    aria-label="Rechercher dans le catalogue"
                    placeholder="Rechercher un produit ou une catégorie..."
                    value={searchTerm}
                    onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1) }}
                    className="pl-10"
                  />
                </div>

                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className="gap-2">
                      <Filter className="h-4 w-4" />
                      Filtrer
                      {activeFilterCount > 0 && (
                        <Badge variant="secondary" className="ml-1 px-1 h-5 min-w-5 justify-center">{activeFilterCount}</Badge>
                      )}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[min(20rem,calc(100vw-1rem))]">
                    <div className="grid gap-4">
                      <div className="space-y-2">
                        <h4 className="font-medium leading-none">Filtres</h4>
                        <p className="text-sm text-muted-foreground">Affinez votre liste de produits</p>
                      </div>
                      <div className="grid gap-2">
                        <div className="grid gap-1">
                          <Label htmlFor="category">Catégorie</Label>
                          <Select value={filterCategory} onValueChange={(val) => { setFilterCategory(val); setCurrentPage(1) }}>
                            <SelectTrigger id="category"><SelectValue placeholder="Toutes les catégories" /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="all">Toutes les catégories</SelectItem>
                              {Object.entries(categories).map(([id, name]) => (
                                <SelectItem key={id} value={id}>{name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="grid gap-1">
                          <Label htmlFor="unit">Unité</Label>
                          <Input id="unit" placeholder="kg, pièces, litres..." value={filterUnit}
                            onChange={(e) => { setFilterUnit(e.target.value); setCurrentPage(1) }} />
                        </div>
                        <div className="grid gap-1">
                          <Label htmlFor="status">Statut stock</Label>
                          <Select value={filterStatus} onValueChange={(val) => { setFilterStatus(val as StockStatusFilter); setCurrentPage(1) }}>
                            <SelectTrigger id="status"><SelectValue placeholder="Tous les statuts" /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="all">Tous les statuts</SelectItem>
                              <SelectItem value="en_stock">
                                <span className="flex items-center gap-2"><span className="inline-block w-2 h-2 rounded-full bg-green-500" />En stock</span>
                              </SelectItem>
                              <SelectItem value="stock_faible">
                                <span className="flex items-center gap-2"><span className="inline-block w-2 h-2 rounded-full bg-yellow-500" />Stock faible</span>
                              </SelectItem>
                              <SelectItem value="critique">
                                <span className="flex items-center gap-2"><span className="inline-block w-2 h-2 rounded-full bg-orange-500" />Critique</span>
                              </SelectItem>
                              <SelectItem value="rupture">
                                <span className="flex items-center gap-2"><span className="inline-block w-2 h-2 rounded-full bg-red-500" />Rupture</span>
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <Button variant="ghost" className="w-full gap-2 text-muted-foreground hover:text-foreground" onClick={handleResetFilters}>
                        <RotateCcw className="h-4 w-4" />Réinitialiser les filtres
                      </Button>
                    </div>
                  </PopoverContent>
                </Popover>

                <Button variant="outline" className="gap-2" onClick={() => setShowImportModal(true)}>Importer</Button>
                <Button variant="outline" className="gap-2" onClick={handleExportCSV}>Exporter</Button>
              </div>

              <div className="ops-ledger-scroller rounded-md border" role="region" tabIndex={0} aria-label="Catalogue des produits">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Produit</TableHead>
                      <TableHead>Catégorie</TableHead>
                      <TableHead>Prix</TableHead>
                      <TableHead>Quantité</TableHead>
                      <TableHead>Unité</TableHead>
                      <TableHead>Statut</TableHead>
                      <TableHead>Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {products.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                          Aucun produit{filterStatus !== "all" ? ` avec le statut "${statusLabel[filterStatus]}"` : ""} trouvé
                        </TableCell>
                      </TableRow>
                    ) : products.map((product) => (
                      <TableRow key={product.id} onClick={() => handleViewDetails(String(product.id))} className="cursor-pointer hover:bg-muted/50 transition-colors">
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <div className="h-8 w-8 rounded-lg bg-muted flex items-center justify-center">
                              {product.product_img
                                ? <img src={product.product_img} alt={product.name} className="h-8 w-8 rounded-lg object-cover" />
                                : <Package className="h-4 w-4 text-muted-foreground" />}
                            </div>
                            <p className="font-medium">{product.name}</p>
                          </div>
                        </TableCell>
                        <TableCell>{product.category ? (categories[product.category] || "Catégorie inconnue") : "Non catégorisé"}</TableCell>
                        <TableCell>{parseFloat(product.price).toLocaleString()} Ariary</TableCell>
                        <TableCell>{product.current_stock}</TableCell>
                        <TableCell>{product.unite_mesure || "—"}</TableCell>
                        <TableCell>{getStatusBadge(product.current_stock, product.stock_threshold)}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Button type="button" variant="ghost" size="icon" aria-label={`Voir ${product.name}`} onClick={(e) => { e.stopPropagation(); handleViewDetails(String(product.id)) }}><Eye /></Button>
                            <Button type="button" variant="ghost" size="icon" aria-label={`Modifier ${product.name}`} onClick={(e) => { e.stopPropagation(); handleEditProduct(product) }}><Edit /></Button>
                            <Button type="button" variant="ghost" size="icon" className="text-destructive" aria-label={`Supprimer ${product.name}`} onClick={(e) => { e.stopPropagation(); handleDeleteClick(product) }}><Trash2 /></Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* ✅ Pagination avec numéros de pages + ellipses */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">
                  Page <span className="font-medium">{currentPage}</span> sur{" "}
                  <span className="font-medium">{totalPages}</span> · {totalCount} produit{totalCount > 1 ? 's' : ''}
                  {filterStatus !== "all" && <> · filtre : <strong>{statusLabel[filterStatus]}</strong></>}
                </p>
                <div className="flex items-center gap-1">
                  <Button variant="outline" size="sm" onClick={() => setCurrentPage(currentPage - 1)} disabled={!hasPreviousPage} className="h-8 w-8 p-0">
                    <ChevronLeft className="h-4 w-4" />
                  </Button>

                  {/* Première page + ellipse */}
                  {getVisiblePages()[0] > 1 && (
                    <>
                      <Button variant="outline" size="sm" onClick={() => setCurrentPage(1)} className="h-8 w-8 p-0 text-xs">1</Button>
                      {getVisiblePages()[0] > 2 && <span className="px-1 text-muted-foreground text-sm">…</span>}
                    </>
                  )}

                  {getVisiblePages().map(page => (
                    <Button key={page} variant={page === currentPage ? "default" : "outline"} size="sm"
                      onClick={() => setCurrentPage(page)} className="h-8 w-8 p-0 text-xs">
                      {page}
                    </Button>
                  ))}

                  {/* Dernière page + ellipse */}
                  {getVisiblePages()[getVisiblePages().length - 1] < totalPages && (
                    <>
                      {getVisiblePages()[getVisiblePages().length - 1] < totalPages - 1 && <span className="px-1 text-muted-foreground text-sm">…</span>}
                      <Button variant="outline" size="sm" onClick={() => setCurrentPage(totalPages)} className="h-8 w-8 p-0 text-xs">{totalPages}</Button>
                    </>
                  )}

                  <Button variant="outline" size="sm" onClick={() => setCurrentPage(currentPage + 1)} disabled={!hasNextPage} className="h-8 w-8 p-0">
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>);
}
