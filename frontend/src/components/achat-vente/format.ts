import type { TFunction } from "i18next"

/** Montant en ariary, sans décimales. */
export function formatAmount(n: number | string): string {
  return new Intl.NumberFormat("fr-MG", { maximumFractionDigits: 0 }).format(Number(n)) + " Ar"
}

export function formatDate(s: string | null | undefined): string {
  if (!s) return "—"
  return new Date(s).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" })
}

/** Date et heure courtes, pour les journaux de transactions. */
export function formatDateTime(s: string | null | undefined): string {
  if (!s) return "—"
  return new Date(s).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
}

/** Valeurs de mode de paiement envoyées à l'API ; les noms de marque ne se traduisent pas. */
export const PAYMENT_MODES = ["Espèces", "Virement", "Chèque", "Orange Money", "YAS", "Airtel Money", "Autre"] as const
const PAYMENT_MODE_KEYS: Record<string, string> = { "Espèces": "cash", "Virement": "transfer", "Chèque": "cheque", "Autre": "other" }

export function paymentModeLabel(t: TFunction, value: string): string {
  const key = PAYMENT_MODE_KEYS[value]
  return key ? t(`ledger.paymentModes.${key}`) : value
}
