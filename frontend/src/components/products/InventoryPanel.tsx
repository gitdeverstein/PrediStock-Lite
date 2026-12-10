import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";


import { Trash2, Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

import { TabsContent } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

interface Props {
  currentHistoriqueDesc: string;
  currentHistoriqueId: number | null;
  handleNextHistorique: () => void;
  handlePreviousHistorique: () => void;
  handleQuantityChange: (id: number, val: string) => void;
  handleSaveInventaire: () => Promise<void>;
  hasNextHistorique: boolean;
  hasPreviousHistorique: boolean;
  inventaire: import("@/types/types").InventaireItem[];
  isDownloadingPdf: boolean;
  isSavingInventaire: boolean;
  list_histo: import("@/types/types").HistoriqueInventaire[];
  localInventaire: { [key: number]: number; };
  Redresser_Inventaire: (id_histo: number) => Promise<void>;
  setShowUploadModal: React.Dispatch<React.SetStateAction<boolean>>;
  Supprimer_Inventaire: (id_histo: number) => Promise<void>;
  Telecharger_pdf: (historiqueId?: number | undefined, description?: string | undefined) => Promise<void>;
}
export function InventoryPanel({ currentHistoriqueDesc, currentHistoriqueId, handleNextHistorique, handlePreviousHistorique, handleQuantityChange, handleSaveInventaire, hasNextHistorique, hasPreviousHistorique, inventaire, isDownloadingPdf, isSavingInventaire, list_histo, localInventaire, Redresser_Inventaire, setShowUploadModal, Supprimer_Inventaire, Telecharger_pdf }: Props) {
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  return (<TabsContent value="metrics">
          <Dialog open={deleteId !== null} onOpenChange={(open) => { if (!open && !deleting) setDeleteId(null) }}>
            <DialogContent onEscapeKeyDown={event => { if (deleting) event.preventDefault() }} onInteractOutside={event => { if (deleting) event.preventDefault() }}>
              <DialogHeader><DialogTitle>Supprimer cet inventaire ?</DialogTitle><DialogDescription>Vous allez supprimer l’inventaire « {currentHistoriqueDesc || `ID ${deleteId}`} » et ses données associées. Cette action est irréversible.</DialogDescription></DialogHeader>
              <DialogFooter><Button variant="outline" disabled={deleting} onClick={() => setDeleteId(null)}>Annuler</Button><Button variant="destructive" disabled={deleting} onClick={async () => { if (deleteId === null) return; setDeleting(true); try { await Supprimer_Inventaire(deleteId); setDeleteId(null) } catch { /* La page affiche le message d’erreur. */ } finally { setDeleting(false) } }}>{deleting ? 'Suppression…' : 'Supprimer'}</Button></DialogFooter>
            </DialogContent>
          </Dialog>
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Inventaire périodique</CardTitle>
                <CardDescription>Suivi des quantités théoriques et physiques</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col xl:flex-row xl:flex-wrap items-stretch gap-3 py-4 border-t">
                  <div className="flex flex-wrap items-center gap-2 min-w-0 justify-center sm:justify-start">
                    <Button variant="outline" size="sm" onClick={handlePreviousHistorique} disabled={!hasPreviousHistorique} className="order-2 sm:order-1 bg-blue-100 hover:bg-blue-200 text-blue-800">Précédente</Button>
                    <span className="order-1 sm:order-2 flex w-full sm:w-auto min-w-0 items-center gap-1 px-3 py-1.5 text-sm font-medium text-foreground bg-accent/50 rounded-md justify-center text-center">
                      Historique - <span className="font-bold text-secondary truncate max-w-[120px] inline-block" title={currentHistoriqueDesc}>{currentHistoriqueDesc || (currentHistoriqueId ? `ID: ${currentHistoriqueId}` : "Aucun")}</span>
                    </span>
                    <Button variant="outline" size="sm" onClick={handleNextHistorique} disabled={!hasNextHistorique} className="order-3 bg-blue-100 hover:bg-blue-200 text-blue-800">Suivante</Button>
                  </div>
                  <div className="flex min-w-0 flex-wrap gap-2">
                    {(() => {
                      const isRedressed = list_histo.find(h => h.id === currentHistoriqueId)?.etat === true;
                      return (
                        <>
                          {Object.keys(localInventaire).length > 0 && (
                            <Button variant="default" size="sm" onClick={handleSaveInventaire} disabled={isSavingInventaire || isRedressed} className="h-auto min-h-9 whitespace-normal bg-orange-500 hover:bg-orange-600 text-white">
                              {isSavingInventaire ? "💾 Sauvegarde..." : "Enregistrer les modifications"}
                            </Button>
                          )}
                          <Button 
                            size="sm" 
onClick={() => currentHistoriqueId && Redresser_Inventaire(currentHistoriqueId)}
                            disabled={!currentHistoriqueId || isRedressed} 
                            className={isRedressed ? "bg-gray-400" : ""}
                          >
                            {isRedressed ? "Déjà redressé" : "Redresser"}
                          </Button>
                          <Button variant="default" size="sm" onClick={() => currentHistoriqueId && Telecharger_pdf(currentHistoriqueId, currentHistoriqueDesc)} disabled={!currentHistoriqueId || isDownloadingPdf || isRedressed} className="bg-green-600 hover:bg-green-700 text-white gap-2">
                            {isDownloadingPdf ? "⏳ Téléchargement..." : <><Download className="h-4 w-4" /> PDF</>}
                          </Button>
                          <Button variant="default" size="sm" onClick={() => setShowUploadModal(true)} disabled={!currentHistoriqueId || isRedressed} className="bg-indigo-600 hover:bg-indigo-700 text-white gap-2">
                            <Upload className="h-4 w-4" /> Importer un PDF
                          </Button>
                          <Button variant="destructive" size="sm" onClick={() => setDeleteId(currentHistoriqueId)} disabled={!currentHistoriqueId} className="gap-2">
                            <Trash2 className="h-4 w-4" /> Supprimer
                          </Button>
                        </>
                      );
                    })()}
                  </div>
                </div>
                <div className="min-w-0 max-w-full overflow-x-auto rounded-md border mt-4">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Produit</TableHead>
                        <TableHead>Produit Dv</TableHead>
                        <TableHead>Qté théorique</TableHead>
                        <TableHead>Qté physique</TableHead>
                        <TableHead>Écart</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {inventaire.length > 0 ? inventaire.map((item) => {
                        const productName  = item.produit_info?.product_mere?.name || "Inconnu"
                        const designDv     = item.produit_info?.designation ?? null   // null si pas de sous-produit
                        const isRedressed  = list_histo.find(h => h.id === currentHistoriqueId)?.etat === true
                      
                        return (
                          <TableRow key={item.id}>
                            {/* Produit parent */}
                            <TableCell>{productName}</TableCell>
                      
                            {/* Produit Dv — vide si pas de sous-produit */}
                            <TableCell>{designDv ?? <span className="text-muted-foreground text-xs italic">—</span>}</TableCell>
                      
                            <TableCell>{item.quantite_theo}</TableCell>
                      
                            <TableCell className="w-[120px]">
                              <Input
                                type="number"
                                aria-label={`Quantité physique de ${productName}${designDv ? ` — ${designDv}` : ''}`}
                                min={0}
                                value={localInventaire[item.id] !== undefined ? localInventaire[item.id] : item.quantite_phy}
                                onChange={(e) => handleQuantityChange(item.id, e.target.value)}
                                className="h-8"
                                disabled={isRedressed}
                              />
                            </TableCell>
                      
                            <TableCell style={{
                              backgroundColor:
                                item.quantite_theo > (localInventaire[item.id] ?? item.quantite_phy)
                                  ? 'rgba(255,0,0,0.1)'
                                  : item.quantite_theo !== (localInventaire[item.id] ?? item.quantite_phy)
                                    ? 'rgba(255,221,0,0.1)'
                                    : 'rgba(7,227,62,0.1)',
                            }}>
                              {(localInventaire[item.id] ?? item.quantite_phy) - item.quantite_theo}
                            </TableCell>
                          </TableRow>
                        )
                      }) : (
                        <TableRow>
                          <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                            Aucune donnée d'inventaire disponible.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>);
}
