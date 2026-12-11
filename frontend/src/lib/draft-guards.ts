/**
 * Contrôles de forme pour les brouillons relus du stockage local : une donnée modifiée à la main
 * ou laissée par une version précédente de l'application ne doit jamais casser un formulaire.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value)
}

export function isNullableNumber(value: unknown): value is number | null {
  return value === null || isNumber(value)
}

export function isOptionalNullableNumber(value: unknown): value is number | null | undefined {
  return value === undefined || isNullableNumber(value)
}

export function isArrayOf<T>(value: unknown, guard: (item: unknown) => item is T): value is T[] {
  return Array.isArray(value) && value.every(guard)
}

/** Ligne de commande ou de vente : produit, déclinaison éventuelle, quantité et prix. */
export function isOrderLine(value: unknown): value is { produit: number | null; produit_dv?: number | null; quantite: number; prix_unitaire: number; remise_applique?: number } {
  return isRecord(value)
    && isNullableNumber(value.produit)
    && isOptionalNullableNumber(value.produit_dv)
    && isNumber(value.quantite)
    && isNumber(value.prix_unitaire)
    && (value.remise_applique === undefined || isNumber(value.remise_applique))
}

export function hasNoProduct(line: { produit: number | null; produit_dv?: number | null }): boolean {
  return !line.produit && !line.produit_dv
}
