import { useQuery } from "@tanstack/react-query"
import api from "@/lib/api-client"

/** Nom de l'entreprise et nom du système, saisis dans Paramètres (`/core/settings/`). */
export interface SystemSettings {
  company_name: string
  system_name: string
}

export const SYSTEM_SETTINGS_KEY = ["system-settings"] as const
/** Valeur par défaut du backend (`SystemSettings.company_name`) : rien de plus à afficher sous la marque. */
export const DEFAULT_COMPANY_NAME = "PrediStock"

export function useSystemSettings(enabled = true) {
  return useQuery({
    queryKey: SYSTEM_SETTINGS_KEY,
    queryFn: async () => (await api.get<SystemSettings>("/core/settings/")).data,
    staleTime: 5 * 60_000,
    enabled,
  })
}
