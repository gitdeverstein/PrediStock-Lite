import { useEffect, useId, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { SearchBar } from "@/components/ui/search-bar"
import { Plus, Trash2 } from "lucide-react"
import type { SupplierLike } from "@/types/suppliers"
import { useToast } from "@/hooks/use-toast"
import { formatDate } from "@/components/achat-vente/format"
import { readInteractions, saveInteractions, type Interaction } from "./interaction-storage"

interface SupplierMetricsProps {
  suppliers: SupplierLike[]
  search: string
  onSearch: (v: string) => void
}

const TH = "h-10 px-3 text-left align-middle text-xs font-medium text-muted-foreground"
const TD = "px-3 py-3 align-middle"
const INTERACTION_TYPES: readonly Interaction["type"][] = ["call", "email", "meeting"]

const isInteractionType = (value: string): value is Interaction["type"] =>
  INTERACTION_TYPES.some(type => type === value)

export function SupplierMetrics({ suppliers, search, onSearch }: SupplierMetricsProps) {
  const { t } = useTranslation()
  const id = useId()
  const { toast } = useToast()
  const [interactions, setInteractions] = useState<Interaction[]>(readInteractions)

  // Sauvegarder les interactions dans localStorage quand elles changent
  useEffect(() => {
    if (!saveInteractions(interactions)) {
      toast({ variant: "destructive", title: t("suppliers.performance.toast.storageTitle"), description: t("suppliers.performance.toast.storage") })
    }
  }, [interactions, toast, t])

  const [newInteraction, setNewInteraction] = useState<Pick<Interaction, "supplierId" | "type" | "note">>({
    supplierId: suppliers[0]?.id ?? "",
    type: "call",
    note: "",
  })

  const safeString = (value?: string | null) => value ?? ""

  const filtered = useMemo(() => {
    const term = safeString(search).toLowerCase()

    return suppliers.filter((s) => {
      return (
        safeString(s.name).toLowerCase().includes(term) ||
        safeString(s.email).toLowerCase().includes(term) ||
        safeString(s.phone).includes(search)
      )
    })
  }, [suppliers, search])

  const filteredInteractions = useMemo(() => {
    const ids = new Set(filtered.map((s) => s.id))
    return interactions
      .filter((i) => ids.has(i.supplierId))
      .sort((a, b) => (a.date < b.date ? 1 : -1))
  }, [interactions, filtered])

  const selectedSupplierId = suppliers.some(s => s.id === newInteraction.supplierId)
    ? newInteraction.supplierId : suppliers[0]?.id ?? ""

  const addInteraction = () => {
    if (!selectedSupplierId || !newInteraction.note.trim()) {
      toast({
        variant: "destructive",
        title: t("suppliers.performance.toast.missingTitle"),
        description: t("suppliers.performance.toast.missing"),
      })
      return
    }

    const newInteractionItem = {
      id: `${Date.now()}`,
      supplierId: selectedSupplierId,
      type: newInteraction.type,
      date: new Date().toISOString().split("T")[0],
      note: newInteraction.note.trim(),
    }

    setInteractions(prev => {
      const updated = [newInteractionItem, ...prev]
      return updated
    })

    setNewInteraction(prev => ({ ...prev, note: "" }))
    toast({
      title: t("suppliers.performance.toast.addedTitle"),
      description: t("suppliers.performance.toast.added"),
    })
  }

  // Fonction pour supprimer une interaction
  const deleteInteraction = (interactionId: string) => {
    setInteractions(prev => prev.filter(i => i.id !== interactionId))
    toast({
      title: t("suppliers.performance.toast.removedTitle"),
      description: t("suppliers.performance.toast.removed"),
    })
  }

  return (
    <div className="space-y-6">
      <SearchBar label={t("suppliers.performance.search")} placeholder={t("suppliers.performance.searchPlaceholder")}
        value={search} onValueChange={onSearch} className="w-full md:w-80" />

      <Card>
        <CardHeader>
          <CardTitle>{t("suppliers.performance.summaryTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="ops-ledger-scroller rounded-lg border" tabIndex={0} role="region" aria-label={t("suppliers.performance.summaryTable")}>
            <table className="w-full text-sm">
              <thead className="border-b bg-(--md-surface-container-low)">
                <tr>
                  <th scope="col" className={TH}>{t("suppliers.performance.columns.name")}</th>
                  <th scope="col" className={`${TH} text-right`}>{t("suppliers.performance.columns.leadTime")}</th>
                  <th scope="col" className={`${TH} text-right`}>{t("suppliers.performance.columns.minOrder")}</th>
                  <th scope="col" className={`${TH} text-right`}>{t("suppliers.performance.columns.maxOrder")}</th>
                  <th scope="col" className={TH}>{t("suppliers.performance.columns.status")}</th>
                  <th scope="col" className={TH}>{t("suppliers.performance.columns.createdAt")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.length === 0 ? (
                  <tr><td colSpan={6} className="py-12 text-center text-muted-foreground">{t("suppliers.performance.empty")}</td></tr>
                ) : filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-(--md-surface-container-low)">
                    <td className={`${TD} font-medium`}>{s.name}</td>
                    <td className={`${TD} whitespace-nowrap text-right tabular-nums`}>{t("suppliers.days", { count: s.leadTime })}</td>
                    <td className={`${TD} text-right tabular-nums`}>{s.minOrderQuantity != null ? s.minOrderQuantity.toLocaleString() : "—"}</td>
                    <td className={`${TD} text-right tabular-nums`}>{s.maxOrderQuantity != null ? s.maxOrderQuantity.toLocaleString() : "—"}</td>
                    <td className={TD}>
                      <span className="ops-pill" data-tone={s.isActive ? "success" : "neutral"}>
                        {s.isActive ? t("suppliers.status.active") : t("suppliers.status.inactive")}
                      </span>
                    </td>
                    <td className={`${TD} whitespace-nowrap text-muted-foreground`}>{s.createdAt ? formatDate(s.createdAt) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("suppliers.performance.interactionsTitle")}</CardTitle>
          <CardDescription>{t("suppliers.performance.interactionsDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <form className="grid gap-4 md:grid-cols-4" onSubmit={e => { e.preventDefault(); addInteraction() }}>
            <div className="space-y-2">
              <Label htmlFor={`${id}-supplier`}>{t("suppliers.performance.supplier")}</Label>
              <NativeSelect id={`${id}-supplier`} value={selectedSupplierId}
                onChange={e => { const v = e.target.value; setNewInteraction((ni) => ({ ...ni, supplierId: v })) }}>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </NativeSelect>
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${id}-type`}>{t("suppliers.performance.type")}</Label>
              <NativeSelect id={`${id}-type`} value={newInteraction.type}
                onChange={e => { const v = e.target.value; if (isInteractionType(v)) setNewInteraction((ni) => ({ ...ni, type: v })) }}>
                {INTERACTION_TYPES.map(type => <option key={type} value={type}>{t(`suppliers.performance.types.${type}`)}</option>)}
              </NativeSelect>
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor={`${id}-note`}>{t("suppliers.performance.note")}</Label>
              <Textarea id={`${id}-note`} rows={2} placeholder={t("suppliers.performance.notePlaceholder")}
                value={newInteraction.note}
                onChange={(e) => setNewInteraction((ni) => ({ ...ni, note: e.target.value }))} />
            </div>
            <div className="md:col-span-4">
              <Button type="submit" variant="tonal"><Plus />{t("suppliers.performance.add")}</Button>
            </div>
          </form>

          {filteredInteractions.length === 0 ? (
            <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">{t("suppliers.performance.noInteractions")}</p>
          ) : (
          <div className="ops-ledger-scroller rounded-lg border" tabIndex={0} role="region" aria-label={t("suppliers.performance.interactionsTable")}>
            <table className="w-full text-sm">
              <thead className="border-b bg-(--md-surface-container-low)">
                <tr>
                  <th scope="col" className={TH}>{t("suppliers.performance.columns2.date")}</th>
                  <th scope="col" className={TH}>{t("suppliers.performance.columns2.supplier")}</th>
                  <th scope="col" className={TH}>{t("suppliers.performance.columns2.type")}</th>
                  <th scope="col" className={TH}>{t("suppliers.performance.columns2.note")}</th>
                  <th scope="col" className={`${TH} w-16 text-right`}><span className="sr-only">{t("suppliers.performance.columns2.actions")}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredInteractions.map((i) => {
                  const supplier = suppliers.find((s) => s.id === i.supplierId)
                  const date = formatDate(i.date)
                  return (
                    <tr key={i.id}>
                      <td className={`${TD} whitespace-nowrap text-muted-foreground`}>{date}</td>
                      <td className={`${TD} font-medium`}>{supplier?.name ?? t("suppliers.performance.unknown")}</td>
                      <td className={TD}><span className="ops-pill" data-tone="neutral">{t(`suppliers.performance.types.${i.type}`)}</span></td>
                      <td className={`${TD} max-w-100 whitespace-pre-wrap`}>{i.note}</td>
                      <td className={`${TD} text-right`}>
                        <Button variant="text" size="icon" aria-label={t("suppliers.performance.remove", { date })}
                          className="text-(--md-error)" onClick={() => deleteInteraction(i.id)}>
                          <Trash2 />
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
