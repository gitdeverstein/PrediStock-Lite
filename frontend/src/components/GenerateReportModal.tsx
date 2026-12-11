import { useId, useState, type FormEvent } from "react"
import { useTranslation } from "react-i18next"
import { FileText, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"

/** Types proposés : la page Rapports traduit chacun en table côté serveur. */
const REPORT_TYPES = ["movements", "alerts", "forecast"] as const
// Formats the backend builds (apps/reports/views.py): Excel would come back as a PDF.
const FORMATS = ["pdf", "csv"] as const

interface GenerateReportModalProps {
  open: boolean
  onClose: () => void
  onGenerate: (data: { type: string; format: string }) => Promise<void>
}

export function GenerateReportModal({ open, onClose, onGenerate }: GenerateReportModalProps) {
  const { t } = useTranslation()
  const id = useId()
  const [reportType, setReportType] = useState("")
  const [format, setFormat] = useState("")
  const [submitting, setSubmitting] = useState(false)

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!reportType || !format || submitting) return
    setSubmitting(true)
    try {
      await onGenerate({ type: reportType, format })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={next => { if (!next && !submitting) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("reportsPage.dialog.title")}</DialogTitle>
          <DialogDescription>{t("reportsPage.dialog.description")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={onSubmit} aria-busy={submitting}>
          <div className="space-y-2">
            <Label htmlFor={`${id}-type`}>{t("reportsPage.dialog.type")}</Label>
            <NativeSelect id={`${id}-type`} required value={reportType} onChange={event => setReportType(event.target.value)}>
              <option value="" disabled>{t("reportsPage.dialog.typePlaceholder")}</option>
              {REPORT_TYPES.map(type => <option key={type} value={type}>{t(`reportsPage.types.${type}`)}</option>)}
            </NativeSelect>
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${id}-format`}>{t("reportsPage.dialog.format")}</Label>
            <NativeSelect id={`${id}-format`} required value={format} onChange={event => setFormat(event.target.value)}>
              <option value="" disabled>{t("reportsPage.dialog.formatPlaceholder")}</option>
              {FORMATS.map(value => <option key={value} value={value}>{t(`reportsPage.formats.${value}`)}</option>)}
            </NativeSelect>
          </div>
          <DialogFooter>
            <Button type="button" variant="outlined" onClick={onClose} disabled={submitting}>{t("reportsPage.dialog.cancel")}</Button>
            <Button type="submit" disabled={!reportType || !format || submitting}>
              {submitting
                ? <><Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />{t("reportsPage.dialog.submitting")}</>
                : <><FileText aria-hidden="true" />{t("reportsPage.dialog.submit")}</>}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
