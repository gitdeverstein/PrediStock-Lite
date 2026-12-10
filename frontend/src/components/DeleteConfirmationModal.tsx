import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

/** Confirmation before a permanent deletion (products, reports). `productName` is the item's display name. */
export default function DeleteConfirmationModal({ isOpen, onClose, onConfirm, productName }: {
  isOpen: boolean
  onClose: () => void
  onConfirm: () => void
  productName: string
}) {
  const { t } = useTranslation()
  return (
    <Dialog open={isOpen} onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("ui.confirmDelete.title", { name: productName })}</DialogTitle>
          <DialogDescription>{t("ui.confirmDelete.text")}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button variant="text" onClick={onClose}>{t("ui.confirmDelete.cancel")}</Button>
          <Button variant="destructive" onClick={onConfirm}>{t("ui.confirmDelete.confirm")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
