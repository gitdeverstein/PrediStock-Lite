import { useRef } from "react"
import { useTranslation } from "react-i18next"
import { FileSpreadsheet } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useFullImport } from "@/hooks/useFullImport"
import { FullImportDialog } from "@/components/settings/FullImportDialog"

/** Carte « Données » de Paramètres, réservée à l'administrateur. */
export function FullImportCard() {
  const { t } = useTranslation()
  const flow = useFullImport()
  const input = useRef<HTMLInputElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const pickFile = () => input.current?.click()

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("settingsPage.data.title")}</CardTitle>
        <CardDescription>{t("settingsPage.data.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex justify-end">
          <Button ref={button} type="button" variant="tonal" onClick={pickFile}>
            <FileSpreadsheet aria-hidden="true" />{t("settingsPage.data.import")}
          </Button>
        </div>
        <input ref={input} type="file" accept=".xlsx" className="hidden" data-testid="full-import-file"
          onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = "" // le même fichier doit pouvoir être choisi de nouveau
            if (file) void flow.analyze(file)
          }} />
        <FullImportDialog flow={flow} pickFile={pickFile} returnFocusTo={() => button.current} />
      </CardContent>
    </Card>
  )
}
