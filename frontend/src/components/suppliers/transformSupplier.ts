import { Supplier } from "@/types/types"
import { SupplierLike } from "@/types/suppliers"

export const transformSupplier = (supplier: Supplier): SupplierLike => ({
  id: supplier.id,
  name: supplier.name,
  email: supplier.email,
  phone: supplier.phone ?? '',
  leadTime: supplier.lead_time ?? 0,
  minOrderQuantity: supplier.min_order_quantity ?? 0,
  maxOrderQuantity: supplier.max_order_quantity ?? 0,
  isActive: Boolean(supplier.is_active),
  createdAt: supplier.created_at
})
