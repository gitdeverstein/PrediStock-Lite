import { useState, useEffect, useCallback, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { LoaderCircle, Plus, Save, Trash2 } from 'lucide-react';
import API from '@/lib/api-client';
import { PanierItem, CreateProductData, PDV } from '@/types/types';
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

interface ProduitInserer {
  id_produit: number;
  nom_produit: string;
  panier: PanierItem[];
}

function isPanierItem(v: unknown): v is PanierItem {
  return isRecord(v) && (v.id === undefined || isNumber(v.id)) && typeof v.designation === "string"
    && isNumber(v.nombre) && isNumber(v.quantite)
    && (v.ref === undefined || typeof v.ref === "string") && (v.is_direct === undefined || typeof v.is_direct === "boolean");
}

function isProduitInserer(v: unknown): v is ProduitInserer {
  return isRecord(v) && isNumber(v.id_produit) && typeof v.nom_produit === "string" && isArrayOf(v.panier, isPanierItem);
}

const ProductManagerEntree = () => {
  const { t } = useTranslation();
  const id = useId();
  const [liste_produit, setListe_produit] = useState<CreateProductData[]>([]);
  const [products, setProducts] = useState<ProduitInserer[]>([]);
  const online = useOnlineStatus();
  // La liste en attente survit à une coupure, un rechargement ou une fermeture d'onglet.
  const draft = useFormDraft<ProduitInserer[]>("entree-stock", products, {
    active: true,
    isEmpty: list => list.length === 0,
    isValid: (v): v is ProduitInserer[] => isArrayOf(v, isProduitInserer),
    restore: setProducts,
  });
  const [showModal, setShowModal] = useState(false);
  const [isloading, setIsloading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectProduit_dv, setSelectProduit_dv] = useState<PDV[]>([]);

  const [formProductId, setFormProductId] = useState<number | ''>('');
  const [formProductName, setFormProductName] = useState<string>('');
  const [formPanierItem, setFormPanierItem] = useState<PanierItem>({
    id: 0,
    designation: '',
    nombre: 1,
    quantite: 1,
    ref: '',
    is_direct: false,
  });
  const [formPanier, setFormPanier] = useState<PanierItem[]>([]);

  const warn = (description: string) =>
    toast({ title: t("stockManager.validation.title"), description, variant: "destructive" });

  const openModal = () => {
    setFormProductId('');
    setFormProductName('');
    setSearchTerm('');
    setFormPanierItem({ id: 0, designation: '', nombre: 1, quantite: 1, ref: '', is_direct: false });
    setFormPanier([]);
    setSelectProduit_dv([]);
    setShowModal(true);
  };

  const addFormPanierItem = () => {
    if (!formPanierItem.id) {
      warn(t("stockManager.validation.selectVariant"));
      return;
    }
    if (formPanierItem.nombre <= 0) {
      warn(t("stockManager.validation.countPositive"));
      return;
    }
    setFormPanier([...formPanier, formPanierItem]);
    setFormPanierItem({ id: 0, designation: '', nombre: 1, quantite: 1, ref: '', is_direct: false });
  };

  const removeFormPanierItem = (index: number) => {
    setFormPanier(formPanier.filter((_, i) => i !== index));
  };

  const saveProduct = () => {
    if (formProductId === '') {
      warn(t("stockManager.validation.selectProduct"));
      return;
    }
    if (formPanier.length === 0) {
      warn(t("stockManager.validation.emptyCart"));
      return;
    }
    setProducts([...products, {
      id_produit: Number(formProductId),
      nom_produit: formProductName,
      panier: formPanier,
    }]);
    setShowModal(false);
  };

  const removeProduct = (index: number) => {
    setProducts(products.filter((_, i) => i !== index));
  };

  const sendSaveProducts = async () => {
    if (products.length === 0) {
      toast({ title: t("stockManager.validation.title"), description: t("stockManager.entry.emptyList") });
      return;
    }

    setIsloading(true);
    try {
      const liste_inserer = {
        liste_inserer: products.map(product => ({
          id_produit: product.id_produit,
          // A direct movement (product without variants) carries no variant id: the backend rejects one.
          panier: product.panier.map(({ id, ...item }) => (item.is_direct ? item : { ...item, id })),
        })),
      };

      // Le titre et la date de l'écran nomment le bon enregistré par le serveur.
      const nom = new URLSearchParams({ titre: t("fileNames.entryVoucher"), date: isoDay() });
      const res = await API.post(`catalogue/produits-dv/entree/?${nom}`, liste_inserer);
      const { url, filename } = res.data;
      await downloadFromUrl(url, filename);

      setProducts([]);
      draft.clear();
      toast({ title: t("stockManager.successTitle"), description: t("stockManager.entry.success") });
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

  // Charge les dérivées du produit parent et pré-sélectionne si besoin
  const fetch_sousProduits = async (
    productId: number,
    productName: string,
    preSelectedDerivId?: number
  ) => {
    try {
      const response = await API.get(`catalogue/produits-dv/par_produit/?product=${productId}`);
      const derivees: PDV[] = response.data;
      setSelectProduit_dv(derivees);

      if (preSelectedDerivId) {
        // L'utilisateur a tapé directement une dérivée → on la pré-sélectionne
        const sel = derivees.find(d => d.id === preSelectedDerivId);
        if (sel) {
          setFormPanierItem(prev => ({
            ...prev,
            id: sel.id,
            designation: sel.designation || '',
            is_direct: false,
          }));
        }
      } else if (derivees.length === 0) {
        // Aucune dérivée → entrée directe sur le produit parent
        setFormPanierItem(prev => ({
          ...prev,
          id: productId,
          designation: productName,
          is_direct: true,
        }));
      } else {
        // Des dérivées existent → reset, l'utilisateur doit choisir
        setFormPanierItem({ id: 0, designation: '', nombre: 1, quantite: 1, ref: '', is_direct: false });
      }
    } catch {
      setSelectProduit_dv([]);
    }
  };

  const selectSearchResult = (prod: CreateProductData) => {
    if (prod.is_deriv) {
      // Dérivée sélectionnée → parent auto-rempli + dérivée pré-sélectionnée
      setFormProductId(prod.parent_id!);
      setFormProductName(prod.parent_name!);
      setSearchTerm(prod.parent_name!);
      fetch_sousProduits(prod.parent_id!, prod.parent_name!, prod.id);
    } else {
      // Produit parent sélectionné
      setFormProductId(prod.id!);
      setFormProductName(prod.name);
      setSearchTerm(prod.name);
      fetch_sousProduits(prod.id!, prod.name);
    }
  };

  useEffect(() => {
    const delayDebounceFn = setTimeout(() => {
      if (searchTerm) FetchProducts_filtered();
      else setListe_produit([]);
    }, 300);
    return () => clearTimeout(delayDebounceFn);
  }, [searchTerm, FetchProducts_filtered]);

  const unit = selectProduit_dv.find(d => d.id === formPanierItem.id)?.infos?.unite_mesure || t("stockManager.unitFallback");

  return (
    <section aria-labelledby={`${id}-title`} className="ops-surface space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="ops-section-title">{t("stockManager.entry.title")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("stockManager.entry.description")}</p>
        </div>
        <Button onClick={openModal}>
          <Plus aria-hidden="true" />{t("stockManager.entry.add")}
        </Button>
      </div>

      <h3 className="text-sm font-medium text-muted-foreground">{t("stockManager.entry.list")}</h3>
      <DraftNotice restoredAt={draft.restoredAt} onDiscard={() => { draft.clear(); setProducts([]); }} />

      {isloading && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          {t("stockManager.saving")}
        </p>
      )}

      {products.length === 0 ? (
        <p className="rounded-lg bg-(--md-surface-container-low) p-4 text-sm text-muted-foreground">{t("stockManager.entry.empty")}</p>
      ) : (
        <>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {products.map((product, productIndex) => (
              <li key={productIndex} className="space-y-2 p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="min-w-0 font-medium">{product.nom_produit}</p>
                  <Button
                    variant="text"
                    size="sm"
                    onClick={() => removeProduct(productIndex)}
                    aria-label={t("stockManager.removeLabel", { name: product.nom_produit })}
                  >
                    <Trash2 aria-hidden="true" />{t("stockManager.remove")}
                  </Button>
                </div>
                {product.panier.length > 0 ? (
                  <ul className="space-y-1 text-sm text-muted-foreground">
                    {product.panier.map((item, variantIndex) => (
                      <li key={variantIndex} className="flex flex-wrap items-center gap-x-2">
                        <span className="text-foreground">{item.designation}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{t("stockManager.entry.line", { count: item.nombre })}</span>
                        {item.ref && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{t("stockManager.entry.lineRef", { ref: item.ref })}</span>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">{t("stockManager.entry.noVariant")}</p>
                )}
              </li>
            ))}
          </ul>
          <Button onClick={sendSaveProducts} disabled={isloading || !online}>
            <Save aria-hidden="true" />{t("stockManager.entry.save")}
          </Button>
        </>
      )}

      <Dialog open={showModal} onOpenChange={setShowModal}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("stockManager.entry.dialogTitle")}</DialogTitle>
            <DialogDescription>{t("stockManager.entry.dialogDescription")}</DialogDescription>
          </DialogHeader>

          <div className="min-w-0 space-y-4">
            <ProductSearchCombobox value={searchTerm} onValueChange={setSearchTerm} results={liste_produit} onSelect={selectSearchResult} />

            {selectProduit_dv.length > 0 ? (
              <div className="space-y-2">
                <Label htmlFor={`${id}-variant`}>{t("stockManager.variant")}</Label>
                <NativeSelect
                  id={`${id}-variant`}
                  value={formPanierItem.id || ''}
                  onChange={(e) => {
                    const variantId = Number(e.target.value);
                    const sel = selectProduit_dv.find((p: PDV) => p.id === variantId);
                    if (sel) {
                      setFormPanierItem(prev => ({
                        ...prev,
                        id: variantId,
                        designation: sel.designation || '',
                        is_direct: false,
                      }));
                    }
                  }}
                >
                  <option value="">{t("stockManager.variantPlaceholder")}</option>
                  {selectProduit_dv.map((prod: PDV) => (
                    <option key={prod.id} value={prod.id}>
                      {t("stockManager.variantOption", { name: prod.designation, count: prod.nombre ?? 0 })}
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
                  value={formPanierItem.nombre}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setFormPanierItem({ ...formPanierItem, nombre: val, quantite: val });
                  }}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`${id}-ref`}>{t("stockManager.reference")}</Label>
                <Input
                  id={`${id}-ref`}
                  value={formPanierItem.ref}
                  onChange={(e) => setFormPanierItem({ ...formPanierItem, ref: e.target.value })}
                  placeholder={t("stockManager.entry.referencePlaceholder")}
                />
              </div>
            </div>

            <Button type="button" variant="tonal" className="w-full" onClick={addFormPanierItem}>
              <Plus aria-hidden="true" />{t("stockManager.entry.addToCart")}
            </Button>

            <div className="space-y-2 border-t border-border pt-4">
              <h3 className="text-sm font-medium">{t("stockManager.entry.cart")}</h3>
              {formPanier.length > 0 ? (
                <ul className="max-h-40 space-y-1 overflow-y-auto">
                  {formPanier.map((item, index) => (
                    <li key={index} className="flex items-center justify-between gap-2 rounded-lg bg-(--md-surface-container-low) px-3 py-1.5 text-sm">
                      <span className="min-w-0">
                        {item.designation} · <span className="tabular-nums">{t("stockManager.entry.line", { count: item.nombre })}</span>
                        {item.ref && <span className="text-muted-foreground"> · {item.ref}</span>}
                      </span>
                      <Button
                        variant="text"
                        size="icon"
                        className="h-8 w-8 shrink-0"
                        onClick={() => removeFormPanierItem(index)}
                        aria-label={t("stockManager.removeLabel", { name: item.designation })}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">{t("stockManager.entry.cartEmpty")}</p>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outlined" onClick={() => setShowModal(false)}>{t("stockManager.cancel")}</Button>
            <Button onClick={saveProduct} disabled={formPanier.length === 0}>
              <Save aria-hidden="true" />{t("stockManager.entry.saveProduct")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
};

export default ProductManagerEntree;
