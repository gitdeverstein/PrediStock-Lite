import { useState } from "react";
import { useTranslation } from "react-i18next"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Trash2, Download, Upload, ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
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

/** Physical below theoretical: shortfall; above: surplus; equal: match. Colour is backed by a word. */
const GAP_STYLE = {
  shortfall: "bg-(--md-error-container) text-(--md-on-error-container)",
  surplus: "bg-(--md-warning-container) text-(--md-on-warning-container)",
  match: "bg-(--md-success-container) text-(--md-on-success-container)",
} as const

export function InventoryPanel({ currentHistoriqueDesc, currentHistoriqueId, handleNextHistorique, handlePreviousHistorique, handleQuantityChange, handleSaveInventaire, hasNextHistorique, hasPreviousHistorique, inventaire, isDownloadingPdf, isSavingInventaire, list_histo, localInventaire, Redresser_Inventaire, setShowUploadModal, Supprimer_Inventaire, Telecharger_pdf }: Props) {
  const { t } = useTranslation()
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  const isRedressed = list_histo.find(h => h.id === currentHistoriqueId)?.etat === true
  const hasEdits = Object.keys(localInventaire).length > 0
  const currentName = currentHistoriqueDesc || (currentHistoriqueId ? t("products.inventory.idLabel", { id: currentHistoriqueId }) : t("products.inventory.none"))

  return (<TabsContent value="metrics">
          <Dialog open={deleteId !== null} onOpenChange={(open) => { if (!open && !deleting) setDeleteId(null) }}>
            <DialogContent onEscapeKeyDown={event => { if (deleting) event.preventDefault() }} onInteractOutside={event => { if (deleting) event.preventDefault() }}>
              <DialogHeader>
                <DialogTitle>{t("products.inventory.deleteTitle")}</DialogTitle>
                <DialogDescription>{t("products.inventory.deleteText", { name: currentHistoriqueDesc || t("products.inventory.idLabel", { id: deleteId }) })}</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outlined" disabled={deleting} onClick={() => setDeleteId(null)}>{t("products.inventory.cancel")}</Button>
                <Button variant="destructive" disabled={deleting} onClick={async () => { if (deleteId === null) return; setDeleting(true); try { await Supprimer_Inventaire(deleteId); setDeleteId(null) } catch { /* La page affiche le message d’erreur. */ } finally { setDeleting(false) } }}>
                  {deleting ? t("products.inventory.deleting") : t("products.inventory.delete")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <Card>
            <CardHeader>
              <CardTitle>{t("products.inventory.title")}</CardTitle>
              <CardDescription>{t("products.inventory.description")}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col gap-3 border-t py-4 xl:flex-row xl:items-center xl:justify-between">
                <nav aria-label={t("products.inventory.navigation")} className="flex min-w-0 items-center gap-2">
                  <Button variant="outlined" size="icon" onClick={handlePreviousHistorique} disabled={!hasPreviousHistorique} aria-label={t("products.inventory.previous")}>
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <p aria-live="polite" className="flex min-w-0 flex-1 items-baseline gap-1.5 rounded-md bg-(--md-surface-container) px-3 py-2 text-sm xl:flex-none">
                    <span className="text-muted-foreground">{t("products.inventory.current")}</span>
                    <span className="truncate font-semibold xl:max-w-56" title={currentName}>{currentName}</span>
                  </p>
                  <Button variant="outlined" size="icon" onClick={handleNextHistorique} disabled={!hasNextHistorique} aria-label={t("products.inventory.next")}>
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </nav>
                <div className="flex min-w-0 flex-wrap gap-2">
                  {hasEdits && (
                    <Button size="sm" onClick={handleSaveInventaire} disabled={isSavingInventaire || isRedressed} aria-busy={isSavingInventaire}>
                      {isSavingInventaire && <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
                      {isSavingInventaire ? t("products.inventory.saving") : t("products.inventory.save")}
                    </Button>
                  )}
                  <Button size="sm" variant={hasEdits ? "tonal" : "filled"}
                    onClick={() => currentHistoriqueId && Redresser_Inventaire(currentHistoriqueId)}
                    disabled={!currentHistoriqueId || isRedressed}>
                    {isRedressed ? t("products.inventory.rectified") : t("products.inventory.rectify")}
                  </Button>
                  <Button size="sm" variant="outlined" onClick={() => currentHistoriqueId && Telecharger_pdf(currentHistoriqueId, currentHistoriqueDesc)} disabled={!currentHistoriqueId || isDownloadingPdf || isRedressed} aria-busy={isDownloadingPdf}>
                    {isDownloadingPdf ? <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Download aria-hidden="true" />}
                    {isDownloadingPdf ? t("products.inventory.downloading") : t("products.inventory.pdf")}
                  </Button>
                  <Button size="sm" variant="outlined" onClick={() => setShowUploadModal(true)} disabled={!currentHistoriqueId || isRedressed}>
                    <Upload aria-hidden="true" /> {t("products.inventory.importPdf")}
                  </Button>
                  <Button size="sm" variant="outlined" className="border-(--md-error) text-destructive" onClick={() => setDeleteId(currentHistoriqueId)} disabled={!currentHistoriqueId}>
                    <Trash2 aria-hidden="true" /> {t("products.inventory.delete")}
                  </Button>
                </div>
              </div>
              <div className="mt-4 min-w-0 max-w-full overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("products.inventory.columns.product")}</TableHead>
                      <TableHead>{t("products.inventory.columns.variant")}</TableHead>
                      <TableHead className="text-right">{t("products.inventory.columns.theoretical")}</TableHead>
                      <TableHead className="text-right">{t("products.inventory.columns.physical")}</TableHead>
                      <TableHead className="text-right">{t("products.inventory.columns.gap")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {inventaire.length > 0 ? inventaire.map((item) => {
                      const productName = item.produit_info?.product_mere?.name || t("products.inventory.unknownProduct")
                      const designDv = item.produit_info?.designation ?? null   // null when there is no variant
                      const physical = localInventaire[item.id] ?? item.quantite_phy
                      const gap = physical - item.quantite_theo
                      const gapStatus = item.quantite_theo > physical ? "shortfall" : item.quantite_theo !== physical ? "surplus" : "match"
                      return (
                        <TableRow key={item.id}>
                          <TableCell>{productName}</TableCell>
                          <TableCell>{designDv ?? <span aria-hidden="true" className="text-muted-foreground">—</span>}</TableCell>
                          <TableCell className="text-right tabular-nums">{item.quantite_theo}</TableCell>
                          <TableCell className="w-[120px]">
                            <Input
                              type="number"
                              inputMode="decimal"
                              aria-label={t("products.inventory.physicalLabel", { name: designDv ? `${productName} — ${designDv}` : productName })}
                              min={0}
                              value={localInventaire[item.id] !== undefined ? localInventaire[item.id] : item.quantite_phy}
                              onChange={(e) => handleQuantityChange(item.id, e.target.value)}
                              className="h-9 text-right tabular-nums"
                              disabled={isRedressed}
                            />
                          </TableCell>
                          <TableCell className="text-right">
                            <span className={`inline-flex items-baseline gap-1.5 rounded-md px-2 py-0.5 tabular-nums ${GAP_STYLE[gapStatus]}`}>
                              <span className="font-semibold">{gap > 0 ? `+${gap}` : gap}</span>
                              <span className="text-xs">{t(`products.inventory.gapStatus.${gapStatus}`)}</span>
                            </span>
                          </TableCell>
                        </TableRow>
                      )
                    }) : (
                      <TableRow>
                        <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                          {t("products.inventory.empty")}
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>);
}
