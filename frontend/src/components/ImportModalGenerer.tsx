import { jobFetch } from "@/services/jobService";
import { apiFetch } from "@/lib/api-client";
import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/components/ui/use-toast'
import { FileImportDialog } from '@/components/FileImportDialog'
import { API_BASE_URL } from '@/config/constants'

interface ImportModalProps {
  isOpen: boolean
  onClose: () => void
  onImport: () => void
}

function importName(file: File) { return `${file.name}_${Date.now()}` }

const ImportModalGenerer: React.FC<ImportModalProps> = ({ isOpen, onClose, onImport }) => {
  const [file, setFile] = useState<File | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(false)
  const { t } = useTranslation()

  const handleImport = async () => {
    if (!file) return
    
    setIsLoading(true)
    
    try {
      const formData = new FormData()
      formData.append('file_uploaded', file)
      formData.append('name', importName(file))
      formData.append('target_table', 'generer')
      formData.append('update_table', 'false')

      const token = localStorage.getItem('token')
      
      const response = await apiFetch(`${API_BASE_URL}/forecasting/data-import/`, {
        method: 'POST',
        body: formData,
        headers: {
          'Authorization': `Bearer ${token}`
        }
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.detail || t('ui.fileImport.genericError'))
      }

      const result = await response.json()
      const execution = await jobFetch(`${API_BASE_URL}/forecasting/execution-pipeline/run-etl/`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data_id: result.id })
      })
      if (!execution.ok) throw new Error(t('imports.movements.startFailed'))
      toast({ title: t('imports.successTitle'), description: t('imports.movements.success') })
      onImport()
      handleClose()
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

  const handleClose = () => {
    setFile(null)
    setIsLoading(false)
    onClose()
  }

  return (
    <FileImportDialog
      open={isOpen}
      title={t('imports.movements.title')}
      description={t('imports.movements.description')}
      file={file}
      loading={isLoading}
      onFileChange={setFile}
      onClose={handleClose}
      onImport={() => { void handleImport() }}
    />
  )
}

export default ImportModalGenerer
