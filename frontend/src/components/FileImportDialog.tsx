import { useId } from "react"
import { useTranslation } from "react-i18next"
import { FileSpreadsheet, LoaderCircle, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"

export const DATA_IMPORT_ACCEPT = ".csv,.xlsx,.xls,.json,.parquet"

/**
 * Habillage commun des imports de fichier (produits, mouvements de stock).
 * Purement visuel : l'envoi reste dans le composant appelant.
 */
export function FileImportDialog({ open, title, description, file, loading, onFileChange, onClose, onImport }: {
  open: boolean
  title: string
  description: string
  file: File | null
  loading: boolean
  onFileChange: (file: File | null) => void
  onClose: () => void
  onImport: () => void
}) {
  const { t } = useTranslation()
  const inputId = useId()
  const hintId = `${inputId}-hint`

  return (
    <Dialog open={open} onOpenChange={next => { if (!next && !loading) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={event => { event.preventDefault(); if (file && !loading) onImport() }}
        >
          <div className="space-y-2">
            <Label htmlFor={inputId}>{t("ui.fileImport.file")}</Label>
            <Input
              id={inputId}
              type="file"
              accept={DATA_IMPORT_ACCEPT}
              className="cursor-pointer"
              disabled={loading}
              aria-describedby={hintId}
              onChange={event => onFileChange(event.target.files?.[0] ?? null)}
            />
            <p id={hintId} className="text-xs text-muted-foreground">{t("ui.fileImport.formats")}</p>
          </div>

          {file && (
            <div className="flex items-center gap-3 rounded-lg bg-(--md-surface-container-low) p-3 text-sm">
              <FileSpreadsheet aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">{t("ui.fileImport.selected")}</p>
                <p className="truncate font-medium" title={file.name}>{file.name}</p>
              </div>
              <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                {t("ui.fileImport.size", { size: file.size / 1024 })}
              </span>
            </div>
          )}

          {loading && (
            <p role="status" className="flex items-center gap-2 rounded-lg bg-(--md-primary-container) p-3 text-sm text-(--md-on-primary-container)">
              <LoaderCircle aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />
              {t("ui.fileImport.processing")}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outlined" onClick={onClose} disabled={loading}>
              {t("ui.fileImport.cancel")}
            </Button>
            <Button type="submit" disabled={loading || !file} aria-busy={loading}>
              {loading
                ? <><LoaderCircle aria-hidden="true" className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />{t("ui.fileImport.submitting")}</>
                : <><Upload aria-hidden="true" className="mr-2 h-4 w-4" />{t("ui.fileImport.submit")}</>}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
