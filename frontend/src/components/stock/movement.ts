/** Types de mouvement connus : leurs libellés vivent sous `movements.types.*`. */
export const MOVEMENT_TYPES = ["IN", "OUT", "RETURN", "SCRAP", "ADJUSTMENT", "ALLOCATION"] as const

export type PillTone = "success" | "danger" | "warning" | "neutral"

export function isKnownMovementType(type: string | null | undefined): type is (typeof MOVEMENT_TYPES)[number] {
  return MOVEMENT_TYPES.some(known => known === type)
}

/** Ton de pastille d'un type de mouvement (entrée, sortie, ajustement, autre). */
export function movementTone(type: string | null | undefined): PillTone {
  if (type === "IN" || type === "RETURN") return "success"
  if (type === "OUT" || type === "SCRAP") return "danger"
  if (type === "ADJUSTMENT") return "warning"
  return "neutral"
}

/** Sens d'une quantité : un ajustement est signé (positif = entrée, négatif = sortie). */
export function movementDirection(type: string | null | undefined, quantity: number): "in" | "out" | null {
  if (type === "IN" || type === "RETURN") return "in"
  if (type === "OUT" || type === "SCRAP") return "out"
  if (type === "ADJUSTMENT") return quantity > 0 ? "in" : quantity < 0 ? "out" : null
  return null
}
