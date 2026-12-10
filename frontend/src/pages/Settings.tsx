import api from "@/lib/api-client";
import { toast } from "sonner";
import { useState, useEffect } from "react"
import { useSettings } from "@/hooks/useSettings"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { 
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"


export default function Settings() {
  const { settings, updateSettings } = useSettings()

  const [systemName, setSystemName] = useState("")
  const [companyName, setCompanyName] = useState("")
  const [themeColor, setThemeColor] = useState(settings.themeColor || "teal")
  const [generalLoaded, setGeneralLoaded] = useState(false)
  const [generalError, setGeneralError] = useState(false)
  const [savingGeneral, setSavingGeneral] = useState(false)

  const saveAppearance = () => {
    if (updateSettings({ themeColor })) {
      toast.success("Préférences d'affichage enregistrées.")
    } else {
      toast.warning("Préférences appliquées pour cette session. Le stockage du navigateur est indisponible.")
    }
  }

  useEffect(() => {
    let active = true
    void api.get<{ company_name: string; system_name: string }>('/core/settings/')
      .then(({ data }) => {
        if (!active) return
        setCompanyName(data.company_name)
        setSystemName(data.system_name)
        setGeneralLoaded(true)
      })
      .catch(() => { if (active) setGeneralError(true) })
    return () => { active = false }
  }, [])

  const handleSaveGeneral = async () => {
    if (!generalLoaded || savingGeneral) return
    setSavingGeneral(true)
    try {
      const { data } = await api.patch<{ company_name: string; system_name: string }>(
        '/core/settings/', { company_name: companyName, system_name: systemName }
      )
      setCompanyName(data.company_name)
      setSystemName(data.system_name)
      toast.success('Paramètres généraux sauvegardés.')
    } catch {
      toast.error('Sauvegarde refusée. Vérifiez vos droits et réessayez.')
    } finally {
      setSavingGeneral(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Paramètres du système</h1>
          <p className="text-muted-foreground">
            Configurer les préférences système et les paramètres globaux
          </p>
        </div>
      </div>

      {/* ===== CONTENU GÉNÉRAL ===== */}
      <div className="grid gap-6 lg:grid-cols-2 mt-6">
            <Card>
              <CardHeader>
                <CardTitle>Informations système</CardTitle>
                <CardDescription>
                  Configuration et informations de base du système
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {generalError && <p role="alert" className="text-sm text-destructive">Impossible de charger les paramètres généraux. Rechargez la page pour réessayer.</p>}
                <div className="space-y-2">
                  <Label htmlFor="company-name">Nom de l'entreprise</Label>
                  {/* ✅ value + onChange au lieu de defaultValue */}
                  <Input
                    id="company-name"
                    value={companyName}
                    disabled={!generalLoaded || savingGeneral}
                    onChange={e => setCompanyName(e.target.value)}
                  />
                </div>
                
                <div className="space-y-2">
                  <Label htmlFor="system-name">Nom du système</Label>
                  {/* ✅ value + onChange au lieu de defaultValue */}
                  <Input
                    id="system-name"
                    value={systemName}
                    disabled={!generalLoaded || savingGeneral}
                    onChange={e => setSystemName(e.target.value)}
                  />
                </div>
                
                


                {/* ✅ Bouton général appelle handleSaveGeneral */}
                <Button
                  className="w-full text-white bg-bouton hover:bg-bouton-hover"
                  variant="outline"
                  onClick={handleSaveGeneral}
                  disabled={!generalLoaded || savingGeneral}
                >
                  {savingGeneral ? "Enregistrement…" : "Enregistrer les paramètres généraux"}
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Préférences d'affichage</CardTitle>
                <CardDescription>
                  Préférences enregistrées dans ce navigateur
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="space-y-2">
                  <Label htmlFor="theme-color">Couleur du thème</Label>
                  <Select
                    value={themeColor}
                    onValueChange={setThemeColor}
                  >
                    <SelectTrigger id="theme-color">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="teal">Sarcelle (par défaut)</SelectItem>
                      <SelectItem value="blue">Bleu</SelectItem>
                      <SelectItem value="green">Vert</SelectItem>
                      <SelectItem value="purple">Violet</SelectItem>
                      <SelectItem value="orange">Orange</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <Button className="w-full whitespace-normal text-white bg-bouton hover:bg-bouton-hover" variant="outline" onClick={saveAppearance}>
                  Enregistrer les paramètres d'apparence
                </Button>
              </CardContent>
            </Card>
          </div>
    </div>
  )
}
