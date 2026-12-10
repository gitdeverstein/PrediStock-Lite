export type StockStatus = "rupture" | "critique" | "stock_faible" | "en_stock"

// Statut stock réel — aligné sur filter_stock_status (filters.py).
// rupture     : stock = 0
// critique    : 0 < stock <= 25% du seuil
// stock_faible: 25% < stock <= 50% du seuil
// en_stock    : stock > 50% du seuil (ou seuil = 0)
export function getStockStatus(current_stock: number, stock_threshold: number): StockStatus {
  if (current_stock === 0) return "rupture"
  if (stock_threshold <= 0) return "en_stock"
  const ratio = current_stock / stock_threshold
  if (ratio <= 0.25) return "critique"
  if (ratio <= 0.50) return "stock_faible"
  return "en_stock"
}
