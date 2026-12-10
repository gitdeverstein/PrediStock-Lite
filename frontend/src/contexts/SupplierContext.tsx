import { useState, useCallback } from "react"
import { SupplierService } from "@/services/api"
import { CreateSupplierData, Supplier } from "@/types/types"
import { useToast } from "@/components/ui/use-toast"
import { SupplierContext } from "./SupplierContextType"
import i18next from "i18next"

export function SupplierProvider({ children }: { children: React.ReactNode }) {
  const [isLoading, setIsLoading] = useState(false)
  const { toast } = useToast()

  const createSupplier = useCallback(async (supplierData: CreateSupplierData): Promise<boolean> => {
    setIsLoading(true)
    try {
        console.log("Donnée auth"+supplierData)
      const response = await SupplierService.createSupplier(supplierData)

      if (response) {
        setIsLoading(false)
        return true
      } else {
        setIsLoading(false)
        return false
      }
    } catch (error) {
      console.error("Erreur lors de la création du fournisseur:", error)
      toast({
        variant: 'destructive',
        title: i18next.t("suppliers.toast.error"),
        description: i18next.t("errors.supplierCreate")
      })
      setIsLoading(false)
      return false
    }
  }, [toast])

  const updateSupplier = useCallback(async (supplierId: string, supplierData: CreateSupplierData): Promise<boolean> => {
    setIsLoading(true)
    try {
      const response = await SupplierService.updateSupplier(supplierId, supplierData)
      setIsLoading(false)
      
      if (response) {
        return true
      }
      return false
    } catch (error) {
      console.error("Erreur lors de la mise à jour:", error)
      setIsLoading(false)
      toast({
        variant: "destructive",
        title: i18next.t("suppliers.toast.error"),
        description: i18next.t("errors.supplierUpdate")
      })
      return false
    }
  }, [toast])

  const getAllSuppliers = useCallback(async (): Promise<Supplier[]> => {
    setIsLoading(true)
    try {
      const response = await SupplierService.getAllSuppliers()
      setIsLoading(false)
      if (Array.isArray(response)) {
        return response as Supplier[]
      }
      return []
    } catch (error) {
      console.error("Erreur lors de la récupération des fournisseurs:", error)
      setIsLoading(false)
      return []
    }
  }, [])

  return (
    <SupplierContext.Provider value={{ createSupplier, updateSupplier, getAllSuppliers, isLoading }}>
      {children}
    </SupplierContext.Provider>
  )
}