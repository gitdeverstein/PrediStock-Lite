import { API_ORIGIN } from "@/lib/api-client";
import { apiFetch } from "@/lib/api-client";
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { AlertCircle, CheckCircle2, FileSpreadsheet, Info, LoaderCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { toast } from "@/components/ui/use-toast"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"

interface ImportSupplierFormProps {
  onClose: () => void
  onImport: (data: ImportedSupplier[]) => Promise<void>
  onSuccess?: () => void
}

interface ImportedSupplier {
  name: string
  email: string
  phone?: string
  address?: string
  lead_time?: number
  min_order_quantity?: number
  max_order_quantity?: number
  products?: string  // ex: "Riz;Maïs;Farine"
}

interface ImportError {
  row: number
  field: string
  message: string
}

const TH = "h-10 px-3 text-left align-middle text-xs font-medium text-muted-foreground whitespace-nowrap"
const TD = "px-3 py-2 align-middle"

export function ImportSupplierForm({ onClose, onSuccess }: ImportSupplierFormProps) {
  const { t } = useTranslation()
  const uid = useId()
  const [isLoading, setIsLoading] = useState(false)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [fileFormat, setFileFormat] = useState("")
  const [previewData, setPreviewData] = useState<ImportedSupplier[]>([])
  const [errors, setErrors] = useState<ImportError[]>([])
  const [step, setStep] = useState<'upload' | 'preview' | 'success'>('upload')
  const [includeHeaders, setIncludeHeaders] = useState(true)
  const [importedCount, setImportedCount] = useState(0)

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] || null
    setSelectedFile(file)
    if (file) {
      const extension = file.name.split('.').pop()?.toLowerCase()
      setFileFormat(extension || '')
    }
  }

  const validateSupplierData = (data: Record<string, unknown>[]): { valid: ImportedSupplier[], errors: ImportError[] } => {
    const valid: ImportedSupplier[] = []
    const errors: ImportError[] = []

    const fieldAliases = {
      name: ['nom', 'names', 'noms', 'name'],
      email: ['email', 'supplier email', 'courriel'],
      phone: ['phone number', 'phone', 'telephone', 'tel'],
      address: ['address', 'adresse'],
      lead_time: ['delai', 'lead time', 'lead_time'],
      min_order_quantity: ['quantité minimale de commande', 'minimum order quantity', 'min_order_quantity'],
      max_order_quantity: ['quantité maximale de commande', 'maximum order quantity', 'max_order_quantity'],
      products: ['products', 'produits', 'articles'],
    }

    const findValueByAliases = (row: Record<string, unknown>, aliases: string[]): string | undefined => {
      return aliases.reduce((found: string | undefined, alias: string) => {
        return found || row[alias]?.toString().trim()
      }, undefined)
    }

    data.forEach((row, index) => {
      const supplier: Partial<ImportedSupplier> = {}
      const rowNum = index + 1

      const name = findValueByAliases(row, fieldAliases.name)
      if (!name) {
        errors.push({ row: rowNum, field: 'name', message: t('supplierImport.validation.nameRequired') })
        return
      }
      supplier.name = name

      const email = findValueByAliases(row, fieldAliases.email)
      if (!email) {
        errors.push({ row: rowNum, field: 'email', message: t('supplierImport.validation.emailRequired') })
        return
      }
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
      if (!emailRegex.test(email)) {
        errors.push({ row: rowNum, field: 'email', message: t('supplierImport.validation.emailInvalid') })
        return
      }
      supplier.email = email

      const phone = findValueByAliases(row, fieldAliases.phone)
      if (phone) supplier.phone = phone

      const address = findValueByAliases(row, fieldAliases.address)
      if (address) supplier.address = address

      const leadTime = findValueByAliases(row, fieldAliases.lead_time)
      if (leadTime) {
        const leadTimeNum = parseInt(leadTime)
        if (isNaN(leadTimeNum) || leadTimeNum < 0) {
          errors.push({ row: rowNum, field: 'lead_time', message: t('supplierImport.validation.leadTimeInvalid') })
          return
        }
        supplier.lead_time = leadTimeNum
      }

      const minOrder = findValueByAliases(row, fieldAliases.min_order_quantity)
      if (minOrder) {
        const minOrderNum = parseInt(minOrder)
        if (isNaN(minOrderNum) || minOrderNum < 0) {
          errors.push({ row: rowNum, field: 'min_order_quantity', message: t('supplierImport.validation.minInvalid') })
          return
        }
        supplier.min_order_quantity = minOrderNum
      }

      const maxOrder = findValueByAliases(row, fieldAliases.max_order_quantity)
      if (maxOrder) {
        const maxOrderNum = parseInt(maxOrder)
        if (isNaN(maxOrderNum) || maxOrderNum < 0) {
          errors.push({ row: rowNum, field: 'max_order_quantity', message: t('supplierImport.validation.maxInvalid') })
          return
        }
        supplier.max_order_quantity = maxOrderNum
      }

      const products = findValueByAliases(row, fieldAliases.products)
      if (products) supplier.products = products

      valid.push(supplier as ImportedSupplier)
    })

    return { valid, errors }
  }

  const parseCSV = (text: string): Record<string, unknown>[] => {
    const lines = text.split('\n').filter(line => line.trim())
    if (lines.length === 0) return []
    const headers = includeHeaders
      ? lines[0].split(',').map(h => h.trim().replace(/"/g, ''))
      : ['name', 'email', 'phone', 'address', 'lead_time', 'min_order_quantity', 'max_order_quantity', 'products']
    const dataLines = includeHeaders ? lines.slice(1) : lines
    return dataLines.map(line => {
      // Gère les valeurs entre guillemets contenant des virgules (ex: "Riz;Maïs")
      const values: string[] = []
      let current = ''
      let inQuotes = false
      for (const char of line) {
        if (char === '"') { inQuotes = !inQuotes }
        else if (char === ',' && !inQuotes) { values.push(current.trim()); current = '' }
        else { current += char }
      }
      values.push(current.trim())
      const row: Record<string, unknown> = {}
      headers.forEach((header, index) => { row[header] = values[index]?.replace(/"/g, '') || '' })
      return row
    })
  }

  const parseJSON = (text: string): Record<string, unknown>[] => {
    try {
      const data = JSON.parse(text)
      return Array.isArray(data) ? data : [data]
    } catch {
      throw new Error(t('supplierImport.validation.jsonInvalid'))
    }
  }

  const parseXLSX = async (file: File): Promise<Record<string, unknown>[]> => {
    // The Excel reader is heavy (~350 kB): fetched only when an Excel file is read.
    let XLSX: typeof import('xlsx')
    try {
      XLSX = await import('xlsx')
    } catch {
      throw new Error(t('supplierImport.validation.excelFailed'))
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = (e) => {
        try {
          const data = e.target?.result
          const workbook = XLSX.read(data, { type: 'binary' })
          const firstSheetName = workbook.SheetNames[0]
          const worksheet = workbook.Sheets[firstSheetName]
          const jsonData = XLSX.utils.sheet_to_json(worksheet, {
            header: includeHeaders ? undefined : ['name', 'email', 'phone', 'address', 'lead_time', 'min_order_quantity', 'max_order_quantity', 'products'],
            blankrows: false
          }) as Record<string, unknown>[]
          resolve(jsonData)
        } catch {
          reject(new Error(t('supplierImport.validation.excelFailed')))
        }
      }
      reader.onerror = () => reject(new Error(t('supplierImport.validation.readFailed')))
      reader.readAsBinaryString(file)
    })
  }

  const handlePreview = async () => {
    if (!selectedFile) return
    setIsLoading(true)
    try {
      let parsedData: Record<string, unknown>[] = []
      switch (fileFormat) {
        case 'csv':
          parsedData = parseCSV(await selectedFile.text())
          break
        case 'json':
          parsedData = parseJSON(await selectedFile.text())
          break
        case 'xlsx':
          parsedData = await parseXLSX(selectedFile)
          break
        default:
          throw new Error(t('supplierImport.validation.unsupported'))
      }
      const { valid, errors } = validateSupplierData(parsedData)
      setPreviewData(valid)
      setErrors(errors)
      setStep('preview')
    } catch (error) {
      console.error("Erreur lors de l'analyse du fichier:", error)
      setErrors([{ row: 0, field: 'file', message: t('supplierImport.validation.parseFailed') }])
    } finally {
      setIsLoading(false)
    }
  }

  const handleImport = async () => {
    if (!selectedFile || previewData.length === 0) {
      toast({ title: t('supplierImport.errorTitle'), description: t('supplierImport.noData'), variant: 'destructive' })
      return
    }
    setIsLoading(true)
    try {
      const token = localStorage.getItem('token')
      const results = { success: 0, errors: 0 }

      for (const supplier of previewData) {
        try {
          const response = await apiFetch(`${API_ORIGIN}/api/catalogue/suppliers/`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
              name: supplier.name,
              email: supplier.email,
              phone: supplier.phone || '',
              address: supplier.address || '',
              lead_time: supplier.lead_time ?? 0,
              min_order_quantity: supplier.min_order_quantity ?? 0,
              max_order_quantity: supplier.max_order_quantity ?? 0,
              is_active: true,
              products: supplier.products || '',
            })
          })

          if (response.ok) {
            results.success++
          } else {
            const err = await response.text()
            console.error(`Erreur fournisseur ${supplier.name}:`, err)
            results.errors++
          }
        } catch (err) {
          console.error(`Erreur réseau pour ${supplier.name}:`, err)
          results.errors++
        }
      }

      if (results.success > 0) {
        setImportedCount(results.success)
        setStep('success')
        // Le parent peut fermer la modale dès onSuccess : le toast garde la confirmation visible.
        if (results.errors === 0) {
          toast({ title: t('supplierImport.successTitle'), description: t('supplierImport.successText', { count: results.success }) })
        }
        if (onSuccess) onSuccess()
      }

      if (results.errors > 0) {
        toast({
          title: results.success > 0 ? t('supplierImport.partialTitle') : t('supplierImport.errorTitle'),
          description: t('supplierImport.partialText', { success: results.success, errors: results.errors }),
          variant: results.success > 0 ? undefined : 'destructive',
        })
      }

    } catch (error) {
      console.error("Erreur lors de l'import:", error)
      toast({
        title: t('supplierImport.errorTitle'),
        description: error instanceof Error && error.message ? error.message : t('supplierImport.genericError'),
        variant: 'destructive',
      })
    } finally {
      setIsLoading(false)
    }
  }

  // Seule une erreur d'analyse du fichier concerne l'étape d'envoi (pas les lignes refusées d'un aperçu).
  const fileError = errors.find(error => error.field === 'file')
  const fileId = `${uid}-file`
  const formatId = `${uid}-format`
  const headersId = `${uid}-headers`

  const renderUploadStep = () => (
    <form className="min-w-0 space-y-5" onSubmit={event => { event.preventDefault(); void handlePreview() }}>
      <div className="space-y-2">
        <Label htmlFor={fileId}>{t('supplierImport.file')}</Label>
        <Input
          id={fileId}
          type="file"
          accept=".csv,.json,.xlsx"
          className="cursor-pointer"
          aria-describedby={`${fileId}-hint`}
          onChange={handleFileChange}
        />
        <p id={`${fileId}-hint`} className="text-xs text-muted-foreground">{t('supplierImport.fileHint')}</p>
        {selectedFile && (
          <div className="flex items-center gap-3 rounded-lg bg-(--md-surface-container-low) p-3 text-sm">
            <FileSpreadsheet aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground" />
            <p className="min-w-0 truncate font-medium" title={selectedFile.name}>{selectedFile.name}</p>
            <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
              {t('supplierImport.size', { size: selectedFile.size / 1024 })}
            </span>
          </div>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 sm:items-end">
        <div className="space-y-2">
          <Label htmlFor={formatId}>{t('supplierImport.format')}</Label>
          <NativeSelect id={formatId} value={fileFormat} onChange={event => setFileFormat(event.target.value)}>
            <option value="" disabled>{t('supplierImport.formatPlaceholder')}</option>
            <option value="csv">CSV</option>
            <option value="json">JSON</option>
            <option value="xlsx">XLSX</option>
          </NativeSelect>
        </div>
        <label htmlFor={headersId} className="flex min-h-10 cursor-pointer items-center gap-3 text-sm">
          <input
            id={headersId}
            type="checkbox"
            className="h-4 w-4 shrink-0 accent-(--md-primary)"
            checked={includeHeaders}
            onChange={(e) => setIncludeHeaders(e.target.checked)}
          />
          {t('supplierImport.headers')}
        </label>
      </div>

      <section aria-labelledby={`${uid}-guide`} className="space-y-2 rounded-lg bg-(--md-surface-container-low) p-4 text-sm">
        <h3 id={`${uid}-guide`} className="flex items-center gap-2 font-medium">
          <Info aria-hidden="true" className="h-4 w-4 text-muted-foreground" />{t('supplierImport.guideTitle')}
        </h3>
        <p className="text-xs text-muted-foreground">{t('supplierImport.guideColumns')}</p>
        <code className="block overflow-x-auto whitespace-nowrap rounded bg-(--md-surface-container-lowest) px-2 py-1 font-mono text-xs">
          name,email,phone,address,lead_time,min_order_quantity,max_order_quantity,products
        </code>
        <p className="text-xs text-muted-foreground">{t('supplierImport.guideExample')}</p>
        <code className="block overflow-x-auto whitespace-nowrap rounded bg-(--md-surface-container-lowest) px-2 py-1 font-mono text-xs">
          Fournisseur A,a@mail.com,+261 34 12 345 67,Antananarivo,7,10,500,Riz;Maïs;Farine
        </code>
        <p>{t('supplierImport.guideRequired')}</p>
        <p>{t('supplierImport.guideProducts')}</p>
      </section>

      {fileError && (
        <p role="alert" className="flex items-center gap-2 rounded-lg bg-(--md-error-container) p-3 text-sm text-(--md-on-error-container)">
          <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
          {t('supplierImport.errorFile', { message: fileError.message })}
        </p>
      )}

      <DialogFooter>
        <Button type="button" variant="outlined" onClick={onClose}>{t('supplierImport.cancel')}</Button>
        <Button type="submit" disabled={!selectedFile || !fileFormat || isLoading} aria-busy={isLoading}>
          {isLoading && <LoaderCircle aria-hidden="true" className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />}
          {isLoading ? t('supplierImport.analysing') : t('supplierImport.preview')}
        </Button>
      </DialogFooter>
    </form>
  )

  const stats = [
    { key: 'valid', value: previewData.length, className: 'bg-(--md-success-container) text-(--md-on-success-container)' },
    { key: 'errors', value: errors.length, className: errors.length > 0 ? 'bg-(--md-error-container) text-(--md-on-error-container)' : 'bg-(--md-surface-container-low)' },
    { key: 'total', value: previewData.length + errors.length, className: 'bg-(--md-surface-container-low)' },
  ] as const

  const renderPreviewStep = () => (
    <div className="min-w-0 space-y-4">
      <dl className="grid grid-cols-3 gap-3">
        {stats.map(stat => (
          <div key={stat.key} className={`rounded-lg p-3 text-center ${stat.className}`}>
            <dt className="text-xs font-medium">{t(`supplierImport.stats.${stat.key}`)}</dt>
            <dd className="ops-number">{stat.value}</dd>
          </div>
        ))}
      </dl>

      {errors.length > 0 && (
        <div role="alert" className="rounded-lg bg-(--md-error-container) p-3 text-sm text-(--md-on-error-container)">
          <p className="flex items-center gap-2 font-medium">
            <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
            {t('supplierImport.errorsTitle', { count: errors.length })}
          </p>
          <ul className="mt-2 space-y-1 pl-6">
            {errors.slice(0, 5).map((error, index) => (
              <li key={index}>{t('supplierImport.errorRow', { row: error.row, message: error.message, field: error.field })}</li>
            ))}
            {errors.length > 5 && <li>{t('supplierImport.errorsMore', { count: errors.length - 5 })}</li>}
          </ul>
        </div>
      )}

      {previewData.length > 0 && (
        <section aria-labelledby={`${uid}-preview`} className="min-w-0 space-y-2">
          <h3 id={`${uid}-preview`} className="text-sm font-medium">{t('supplierImport.previewTitle')}</h3>
          <div className="ops-surface ops-ledger-scroller max-h-64 overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="bg-(--md-surface-container-low)">
                <tr>
                  <th scope="col" className={TH}>{t('supplierImport.columns.name')}</th>
                  <th scope="col" className={TH}>{t('supplierImport.columns.email')}</th>
                  <th scope="col" className={TH}>{t('supplierImport.columns.phone')}</th>
                  <th scope="col" className={TH}>{t('supplierImport.columns.address')}</th>
                  <th scope="col" className={TH}>{t('supplierImport.columns.leadTime')}</th>
                  <th scope="col" className={TH}>{t('supplierImport.columns.quantities')}</th>
                  <th scope="col" className={TH}>{t('supplierImport.columns.products')}</th>
                </tr>
              </thead>
              <tbody>
                {previewData.slice(0, 5).map((supplier, index) => (
                  <tr key={index} className="border-t border-border">
                    <td className={`${TD} font-medium`}>{supplier.name}</td>
                    <td className={TD}>{supplier.email}</td>
                    <td className={`${TD} whitespace-nowrap`}>{supplier.phone || '—'}</td>
                    <td className={TD}>{supplier.address || '—'}</td>
                    <td className={`${TD} whitespace-nowrap`}>{supplier.lead_time ? t('supplierImport.days', { count: supplier.lead_time }) : '—'}</td>
                    <td className={`${TD} whitespace-nowrap tabular-nums`}>{supplier.min_order_quantity || '—'} / {supplier.max_order_quantity || '—'}</td>
                    <td className={TD}>{supplier.products?.replace(/;/g, ', ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <DialogFooter className="gap-2">
        <Button type="button" variant="text" onClick={() => setStep('upload')} disabled={isLoading}>{t('supplierImport.back')}</Button>
        <Button type="button" variant="outlined" onClick={onClose} disabled={isLoading}>{t('supplierImport.cancel')}</Button>
        <Button type="button" onClick={() => void handleImport()} disabled={previewData.length === 0 || isLoading} aria-busy={isLoading}>
          {isLoading && <LoaderCircle aria-hidden="true" className="mr-2 h-4 w-4 animate-spin motion-reduce:animate-none" />}
          {isLoading ? t('supplierImport.importing') : t('supplierImport.import', { count: previewData.length })}
        </Button>
      </DialogFooter>
    </div>
  )

  const renderSuccessStep = () => (
    <div role="status" className="space-y-4 py-4 text-center">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-(--md-success-container) text-(--md-on-success-container)">
        <CheckCircle2 aria-hidden="true" className="h-7 w-7" />
      </div>
      <div className="space-y-1">
        <h3 className="text-lg font-semibold">{t('supplierImport.successTitle')}</h3>
        <p className="text-sm text-muted-foreground">{t('supplierImport.successText', { count: importedCount })}</p>
      </div>
      <Button type="button" onClick={onClose}>{t('supplierImport.close')}</Button>
    </div>
  )

  return (
    <Dialog open onOpenChange={open => { if (!open && !isLoading) onClose() }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('supplierImport.title')}</DialogTitle>
          <DialogDescription>{t('supplierImport.description')}</DialogDescription>
        </DialogHeader>
        {step === 'upload' && renderUploadStep()}
        {step === 'preview' && renderPreviewStep()}
        {step === 'success' && renderSuccessStep()}
      </DialogContent>
    </Dialog>
  )
}
