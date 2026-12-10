export function inventoryStatus(quantity: number, threshold: number) {
  if (quantity === 0) return 'Rupture'
  if (threshold > 0 && quantity / threshold <= .25) return 'Critique'
  if (threshold > 0 && quantity / threshold <= .5) return 'Stock faible'
  return 'En stock'
}