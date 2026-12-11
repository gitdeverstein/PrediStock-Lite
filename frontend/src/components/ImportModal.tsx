import { API_BASE_URL, apiFetch } from "@/lib/api-client";
import { jobFetch } from "@/services/jobService";
import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/components/ui/use-toast'
import { FileImportDialog } from '@/components/FileImportDialog'

/** Table cible côté backend : `produit` (catalogue, page Produits) ou `generer` (mouvements, page Stock). */
export type ImportTarget = 'produit' | 'generer'

interface ImportModalProps {
  target: ImportTarget
  isOpen: boolean
  onClose: () => void
  /** Appelé après le dépôt du fichier et le démarrage du traitement. */
  onSuccess?: () => void
}

const ImportModal: React.FC<ImportModalProps> = ({ target, isOpen, onClose, onSuccess }) => {
  const [file, setFile] = useState<File | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(false)
  const { t } = useTranslation()
  const copy = target === 'produit'
    ? { title: t('imports.products.title'), description: t('imports.products.description'), success: t('imports.products.success') }
    : { title: t('imports.movements.title'), description: t('imports.movements.description'), success: t('imports.movements.success') }

  const handleClose = () => {
    setFile(null)
    setIsLoading(false)
    onClose()
  }

  const handleImport = async () => {
    if (!file) return
    setIsLoading(true)
    try {
      const formData = new FormData()
      formData.append('file_uploaded', file)
      formData.append('name', `${file.name}_${Date.now()}`)
      formData.append('target_table', target)
      formData.append('update_table', 'false')

      const response = await apiFetch(`${API_BASE_URL}/forecasting/data-import/`, { method: 'POST', body: formData })
      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.file_uploaded?.[0] || errorData.detail || t('ui.fileImport.genericError'))
      }

      const result = await response.json()
      const execution = await jobFetch(`${API_BASE_URL}/forecasting/execution-pipeline/run-etl/`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data_id: result.id })
      })
      if (!execution.ok) throw new Error(t('imports.startFailed'))

      toast({ title: t('imports.successTitle'), description: copy.success })
      handleClose()
      onSuccess?.()
    } catch (error) {
      console.error('Erreur lors de l\'import:', error)
      toast({
        title: t('ui.fileImport.errorTitle'),
        description: error instanceof Error && error.message ? error.message : t('ui.fileImport.genericError'),
        variant: 'destructive',
      })
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <FileImportDialog
      open={isOpen}
      title={copy.title}
      description={copy.description}
      file={file}
      loading={isLoading}
      onFileChange={setFile}
      onClose={handleClose}
      onImport={() => { void handleImport() }}
    />
  )
}

export default ImportModal
