import { useState, useEffect, useCallback, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { LoaderCircle, Minus, Save, Trash2 } from 'lucide-react';
import API from '@/lib/api-client';
import { CreateProductData, PDV } from '@/types/types';
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { ProductSearchCombobox } from "@/components/stock-manager/ProductSearchCombobox";
import { downloadFromUrl } from "@/utils/blobUtils";
import { useFormDraft } from "@/hooks/useFormDraft";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { DraftNotice } from "@/components/DraftNotice";
import { isArrayOf, isNumber, isRecord } from "@/lib/draft-guards";
import { isoDay } from "@/lib/filenames"

interface StockExitItem {
  id_produit: number;
  nom_produit: string;
  quantite: number;   // Poids (kg) ou quantité standard
  count?: number;     // Optionnel : nombre d'unités (override manuel)
  designation: string;
  id_deriv?: number;
  ref?: string;
  is_direct?: boolean;
}

interface ExitDraft { stockExits: StockExitItem[]; raison: string }

function isStockExitItem(v: unknown): v is StockExitItem {
  return isRecord(v) && isNumber(v.id_produit) && typeof v.nom_produit === "string" && isNumber(v.quantite)
    && (v.count === undefined || isNumber(v.count)) && typeof v.designation === "string"
    && (v.id_deriv === undefined || isNumber(v.id_deriv))
    && (v.ref === undefined || typeof v.ref === "string") && (v.is_direct === undefined || typeof v.is_direct === "boolean");
}

const ProductManagerSortie = () => {
  const { t } = useTranslation();
  const id = useId();
  const [liste_produit, setListe_produit] = useState<CreateProductData[]>([]);
  const [stockExits, setStockExits] = useState<StockExitItem[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [isloading, setIsloading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [liste_deriv, setListe_deriv] = useState<PDV[]>([]);
  const [selectedDerivId, setSelectedDerivId] = useState<number | ''>('');
  const [raison, setRaison] = useState<string>('');
  const online = useOnlineStatus();
  // Les sorties en attente et leur motif survivent à une coupure, un rechargement ou une fermeture d'onglet.
  const draft = useFormDraft<ExitDraft>("sortie-stock", { stockExits, raison }, {
    active: true,
    isEmpty: d => d.stockExits.length === 0 && !d.raison.trim(),
    isValid: (v): v is ExitDraft => isRecord(v) && typeof v.raison === "string" && isArrayOf(v.stockExits, isStockExitItem),
    restore: d => { setStockExits(d.stockExits); setRaison(d.raison); },
  });
  const [isDirect, setIsDirect] = useState(false); // produit sans dérivée

  const [formProductId, setFormProductId] = useState<number | ''>('');
  const [formProductName, setFormProductName] = useState<string>('');
  const [formExitItem, setFormExitItem] = useState<StockExitItem>({
    id_produit: 0,
    nom_produit: '',
    quantite: 1,
    count: undefined,
    designation: '',
    ref: '',
  });

  const warn = (description: string, title = t("stockManager.validation.title")) =>
    toast({ title, description, variant: "destructive" });

  const openModal = () => {
    setFormProductId('');
    setFormProductName('');
    setSearchTerm('');
    setFormExitItem({ id_produit: 0, nom_produit: '', quantite: 1, count: undefined, designation: '', ref: '' });
    setSelectedDerivId('');
    setListe_deriv([]);
    setIsDirect(false);
    setShowModal(true);
  };

  const addExitItem = () => {
    if (formProductId === '') {
      warn(t("stockManager.validation.selectProduct"));
      return;
    }
    if (formExitItem.quantite <= 0) {
      warn(t("stockManager.validation.quantityPositive"));
      return;
    }

    // Résoudre la désignation
    let designation = formExitItem.designation?.trim() || '';
    if (!designation && selectedDerivId !== '') {
      const deriv = liste_deriv.find(d => d.id === Number(selectedDerivId));
      if (deriv) designation = deriv.designation || '';
    }

    if (!designation) {
      warn(t("stockManager.validation.selectVariant"));
      return;
    }

    // Vérification stock côté frontend pour les dérivées
    if (!isDirect && selectedDerivId !== '') {
      const deriv = liste_deriv.find(d => d.id === Number(selectedDerivId));
      if (deriv && deriv.nombre !== undefined && formExitItem.quantite > deriv.nombre) {
        warn(
          t("stockManager.validation.insufficient", { available: deriv.nombre, requested: formExitItem.quantite }),
          t("stockManager.validation.insufficientTitle"),
        );
        return;
      }
    }

    setStockExits(prev => [...prev, {
      id_produit: Number(formProductId),
      nom_produit: formProductName,
      quantite: formExitItem.quantite,
      count: formExitItem.count,
      designation,
      id_deriv: isDirect ? undefined : (selectedDerivId === '' ? undefined : Number(selectedDerivId)),
      ref: formExitItem.ref || '',
      is_direct: isDirect,
    }]);

    // Reset du formulaire dans la modale (on garde la modale ouverte pour ajouter d'autres sorties)
    setFormExitItem({ id_produit: 0, nom_produit: '', quantite: 1, count: undefined, designation: '', ref: '' });
    setFormProductId('');
    setFormProductName('');
    setSearchTerm('');
    setSelectedDerivId('');
    setListe_deriv([]);
    setIsDirect(false);
  };

  const removeExitItem = (index: number) => {
    setStockExits(stockExits.filter((_, i) => i !== index));
  };

  const sendStockExits = async () => {
    if (stockExits.length === 0) {
      toast({ title: t("stockManager.validation.title"), description: t("stockManager.exit.emptyList") });
      return;
    }
    if (!raison.trim()) {
      warn(t("stockManager.validation.reasonRequired"));
      document.getElementById(`${id}-reason`)?.focus();
      return;
    }

    setIsloading(true);

    // Grouper par produit parent
    const grouped: Record<number, {
      id?: number;
      quantite: number;
      count?: number;
      designation: string;
      ref?: string;
      is_direct?: boolean;
    }[]> = {};

    stockExits.forEach(item => {
      const pid = Number(item.id_produit);
      if (!grouped[pid]) grouped[pid] = [];
      grouped[pid].push({
        // No id for a direct movement (product without variants): the backend rejects null.
        ...(item.id_deriv != null ? { id: item.id_deriv } : {}),
        quantite: item.quantite,
        count: item.count,
        designation: item.designation,
        ref: item.ref,
        is_direct: item.is_direct ?? false,
      });
    });

    const payload = {
      liste_sortie: Object.keys(grouped).map(key => ({
        id_produit: Number(key),
        panier: grouped[Number(key)],
      })),
      raison: raison.trim(),
    };

    try {
      // Le titre et la date de l'écran nomment le bon enregistré par le serveur.
      const nom = new URLSearchParams({ titre: t("fileNames.exitVoucher"), date: isoDay() });
      const res = await API.post(`catalogue/produits-dv/sortie/?${nom}`, payload);
      const { url, filename } = res.data;
      await downloadFromUrl(url, filename);

      setStockExits([]);
      setRaison('');
      draft.clear();
      setShowModal(false);
      toast({ title: t("stockManager.successTitle"), description: t("stockManager.exit.success") });
    } catch (err: unknown) {
      // The raw error is an HTTP status ("Request failed with status code 400"): log it, show the translated message.
      console.error(err);
      toast({ title: t("stockManager.errorTitle"), description: t("stockManager.saveError"), variant: "destructive" });
    } finally {
      setIsloading(false);
    }
  };

  const FetchProducts_filtered = useCallback(async () => {
    try {
      const res = await API.post("catalogue/products/", { chercher: searchTerm });
      setListe_produit(res.data || []);
    } catch {
      setListe_produit([]);
    }
  }, [searchTerm]);

  // Charge les dérivées et pré-sélectionne si besoin
  const FetchDerivproduit = async (
    productId: number,
    name: string,
    preSelectedDerivId?: number
  ) => {
    try {
      const response = await API.get(`catalogue/produits-dv/par_produit/?product=${productId}`);
      const derivees: PDV[] = response.data;
      setListe_deriv(derivees);

      if (preSelectedDerivId) {
        // L'utilisateur a tapé directement une dérivée → pré-sélectionner
        const sel = derivees.find(d => d.id === preSelectedDerivId);
        setSelectedDerivId(preSelectedDerivId);
        setIsDirect(false);
        if (sel) {
          setFormExitItem(prev => ({ ...prev, designation: sel.designation || '' }));
        }
      } else if (derivees.length === 0) {
        // Aucune dérivée → sortie directe
        setSelectedDerivId('');
        setIsDirect(true);
        setFormExitItem(prev => ({ ...prev, designation: name }));
      } else {
        // Des dérivées existent → l'utilisateur choisit
        setSelectedDerivId('');
        setIsDirect(false);
        setFormExitItem(prev => ({ ...prev, designation: '' }));
      }
    } catch {
      setListe_deriv([]);
      setIsDirect(false);
    }
  };

  const selectSearchResult = (prod: CreateProductData) => {
    if (prod.is_deriv) {
      // Dérivée sélectionnée → parent auto-rempli + dérivée pré-sélectionnée
      setFormProductId(prod.parent_id!);
      setFormProductName(prod.parent_name!);
      setSearchTerm(prod.parent_name!);
      FetchDerivproduit(prod.parent_id!, prod.parent_name!, prod.id);
    } else {
      // Produit parent sélectionné
      setFormProductId(prod.id!);
      setFormProductName(prod.name);
      setSearchTerm(prod.name);
      FetchDerivproduit(prod.id!, prod.name);
    }
  };

  useEffect(() => {
    const delayDebounceFn = setTimeout(() => {
      if (searchTerm) FetchProducts_filtered();
      else setListe_produit([]);
    }, 300);
    return () => clearTimeout(delayDebounceFn);
  }, [searchTerm, FetchProducts_filtered]);

  const unit = liste_deriv.find(d => d.id === Number(selectedDerivId))?.infos?.unite_mesure || t("stockManager.unitFallback");

  return (
    <section aria-labelledby={`${id}-title`} className="ops-surface space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="ops-section-title">{t("stockManager.exit.title")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("stockManager.exit.description")}</p>
        </div>
        <Button onClick={openModal}>
          <Minus aria-hidden="true" />{t("stockManager.exit.add")}
        </Button>
      </div>

      <h3 className="text-sm font-medium text-muted-foreground">{t("stockManager.exit.list")}</h3>
      <DraftNotice restoredAt={draft.restoredAt} onDiscard={() => { draft.clear(); setStockExits([]); setRaison(''); }} />

      {isloading && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          {t("stockManager.saving")}
        </p>
      )}

      {stockExits.length === 0 ? (
        <p className="rounded-lg bg-(--md-surface-container-low) p-4 text-sm text-muted-foreground">{t("stockManager.exit.empty")}</p>
      ) : (
        <>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {stockExits.map((item, index) => (
              <li key={index} className="flex items-start justify-between gap-3 p-4">
                <div className="min-w-0 space-y-1">
                  <p className="font-medium">{item.nom_produit}</p>
                  <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                    {item.designation !== item.nom_produit && (
                      <>
                        <span className="text-foreground">{item.designation}</span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <span className="tabular-nums">{t("stockManager.entry.line", { count: item.quantite })}</span>
                    {item.ref && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{t("stockManager.entry.lineRef", { ref: item.ref })}</span>
                      </>
                    )}
                    {item.is_direct && <span className="ops-pill" data-tone="neutral">{t("stockManager.exit.direct")}</span>}
                  </p>
                </div>
                <Button
                  variant="text"
                  size="sm"
                  onClick={() => removeExitItem(index)}
                  aria-label={t("stockManager.removeLabel", { name: item.nom_produit })}
                >
                  <Trash2 aria-hidden="true" />{t("stockManager.remove")}
                </Button>
              </li>
            ))}
          </ul>

          <div className="space-y-2">
            <Label htmlFor={`${id}-reason`}>
              {t("stockManager.exit.reason")} <span aria-hidden="true" className="text-(--md-error)">*</span>
            </Label>
            <Input
              id={`${id}-reason`}
              value={raison}
              required
              aria-required="true"
              placeholder={t("stockManager.exit.reasonPlaceholder")}
              onChange={(e) => setRaison(e.target.value)}
            />
          </div>

          <Button onClick={sendStockExits} disabled={isloading || !online}>
            <Save aria-hidden="true" />{t("stockManager.exit.save")}
          </Button>
        </>
      )}

      <Dialog open={showModal} onOpenChange={setShowModal}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("stockManager.exit.dialogTitle")}</DialogTitle>
            <DialogDescription>{t("stockManager.exit.dialogDescription")}</DialogDescription>
          </DialogHeader>

          <div className="min-w-0 space-y-4">
            <ProductSearchCombobox value={searchTerm} onValueChange={setSearchTerm} results={liste_produit} onSelect={selectSearchResult} />

            {liste_deriv.length > 0 ? (
              <div className="space-y-2">
                <Label htmlFor={`${id}-variant`}>{t("stockManager.variant")}</Label>
                <NativeSelect
                  id={`${id}-variant`}
                  value={selectedDerivId === '' ? '' : String(selectedDerivId)}
                  onChange={(e) => {
                    const v = e.target.value;
                    const derivId = v === '' ? '' : Number(v);
                    setSelectedDerivId(derivId);
                    const deriv = liste_deriv.find(d => d.id === Number(derivId));
                    if (deriv) {
                      setFormExitItem(prev => ({ ...prev, designation: deriv.designation || '' }));
                    }
                  }}
                >
                  <option value="">{t("stockManager.variantPlaceholder")}</option>
                  {liste_deriv.map((deriv: PDV) => (
                    <option key={deriv.id} value={deriv.id}>
                      {t("stockManager.variantOption", { name: deriv.designation, count: deriv.nombre ?? 0 })}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            ) : formProductId !== '' ? (
              <p className="rounded-lg bg-(--md-surface-container-low) p-3 text-sm text-muted-foreground">
                {t("stockManager.direct", { name: formProductName })}
              </p>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor={`${id}-quantity`}>{t("stockManager.quantity", { unit })}</Label>
                <Input
                  id={`${id}-quantity`}
                  type="number"
                  step="any"
                  min={0}
                  value={formExitItem.quantite}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setFormExitItem({ ...formExitItem, quantite: val });
                  }}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${id}-ref`}>{t("stockManager.reference")}</Label>
                <Input
                  id={`${id}-ref`}
                  value={formExitItem.ref}
                  onChange={(e) => setFormExitItem({ ...formExitItem, ref: e.target.value })}
                  placeholder={t("stockManager.exit.referencePlaceholder")}
                />
              </div>
            </div>

            <Button type="button" variant="tonal" className="w-full" onClick={addExitItem}>
              <Minus aria-hidden="true" />{t("stockManager.exit.addExit")}
            </Button>

            {stockExits.length > 0 && (
              <div className="space-y-2 border-t border-border pt-4">
                <h3 className="text-sm font-medium">{t("stockManager.exit.pending", { count: stockExits.length })}</h3>
                <ul className="max-h-36 space-y-1 overflow-y-auto">
                  {stockExits.map((item, index) => (
                    <li key={index} className="flex items-center justify-between gap-2 rounded-lg bg-(--md-surface-container-low) px-3 py-1.5 text-sm">
                      <span className="min-w-0">
                        {item.nom_produit}{item.designation !== item.nom_produit && ` · ${item.designation}`} · <span className="tabular-nums">{t("stockManager.entry.line", { count: item.quantite })}</span>
                      </span>
                      <Button
                        variant="text"
                        size="icon"
                        className="h-8 w-8 shrink-0"
                        onClick={() => removeExitItem(index)}
                        aria-label={t("stockManager.removeLabel", { name: item.nom_produit })}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outlined" onClick={() => setShowModal(false)}>{t("stockManager.exit.done")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
};

export default ProductManagerSortie;
