import i18next from "i18next"
import type { TFunction } from "i18next"

/** Locale Intl de la langue active ; tout ce qui n'est pas l'anglais retombe sur le français. */
export function appLocale(): string {
  return i18next.resolvedLanguage === "en" ? "en-US" : "fr-FR"
}

/**
 * Nombre formaté selon la langue active. L'espace fine (U+202F) du français devient une
 * espace insécable normale : l'approche serrée des grands chiffres la rendait invisible.
 */
export function formatNumber(n: number | string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(appLocale(), options).format(Number(n)).replace(/\u202F/g, "\u00A0")
}

/** Montant en ariary, sans décimales. */
export function formatAmount(n: number | string): string {
  return formatNumber(n, { maximumFractionDigits: 0 }) + " Ar"
}

/** Date selon la langue active ; « — » si absente ou invalide. */
export function formatDateWith(s: string | number | Date | null | undefined, options: Intl.DateTimeFormatOptions): string {
  if (s === null || s === undefined || s === "") return "—"
  const d = s instanceof Date ? s : new Date(s)
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString(appLocale(), options) : "—"
}

export function formatDate(s: string | null | undefined): string {
  return formatDateWith(s, { day: "2-digit", month: "short", year: "numeric" })
}

/** Date et heure courtes, pour les journaux de transactions. */
export function formatDateTime(s: string | null | undefined): string {
  return formatDateWith(s, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
}

/** Valeurs de mode de paiement envoyées à l'API ; les noms de marque ne se traduisent pas. */
export const PAYMENT_MODES = ["Espèces", "Virement", "Chèque", "Orange Money", "YAS", "Airtel Money", "Autre"] as const
const PAYMENT_MODE_KEYS: Record<string, string> = { "Espèces": "cash", "Virement": "transfer", "Chèque": "cheque", "Autre": "other" }

export function paymentModeLabel(t: TFunction, value: string): string {
  const key = PAYMENT_MODE_KEYS[value]
  return key ? t(`ledger.paymentModes.${key}`) : value
}
