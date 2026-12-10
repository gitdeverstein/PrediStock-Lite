import { API_ORIGIN } from "@/lib/api-client";
import { jobFetch } from "@/services/jobService";
import { apiFetch } from "@/lib/api-client";
import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/components/ui/use-toast'
import { FileImportDialog } from '@/components/FileImportDialog'

interface ProcessedProduct {
  id: string
  name: string
  category: string
  price: number
  stock: number
  status: string
  image: string
  sold: number
  revenue: number
}

interface ImportModalProps {
  isOpen: boolean
  onClose: () => void
  onImport: (data: ProcessedProduct[]) => void
  onSuccess?: () => void
}

const ImportModal: React.FC<ImportModalProps> = ({ isOpen, onClose, onSuccess }) => {
  const [file, setFile] = useState<File | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(false)
  const { t } = useTranslation()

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
      formData.append('target_table', 'produit')
      formData.append('update_table', 'false')

      const token = localStorage.getItem('token')
      
      const response = await apiFetch(`${API_ORIGIN}/api/forecasting/data-import/`, {
        method: 'POST',
        body: formData,
        headers: { 'Authorization': `Bearer ${token}` }
      })

      if (!response.ok) {
        const errorData = await response.json()
        const message = errorData.file_uploaded?.[0] || errorData.detail || t('ui.fileImport.genericError')
        throw new Error(message)
      }

      const result = await response.json()

      const etlResponse = await jobFetch(`${API_ORIGIN}/api/forecasting/execution-pipeline/run-etl/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ data_id: result.id })
      })
      await etlResponse.json()

      toast({ title: t('imports.successTitle'), description: t('imports.products.success') })
      handleClose()
      onSuccess?.()  // ← ici, à l'intérieur du composant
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
      title={t('imports.products.title')}
      description={t('imports.products.description')}
      file={file}
      loading={isLoading}
      onFileChange={setFile}
      onClose={handleClose}
      onImport={() => { void handleImport() }}
    />
  )
}

export default ImportModal