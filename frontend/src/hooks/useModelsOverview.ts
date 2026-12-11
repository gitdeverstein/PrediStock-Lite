import { useCallback, useEffect, useRef, useState } from "react"
import { fetchModelsOverview } from "@/services/modelsService"
import type { ModelsOverview } from "@/lib/models-overview"

export interface OverviewState {
  status: "loading" | "error" | "ready"
  data: ModelsOverview | null
}

/**
 * Charge la vue d'ensemble une seule fois au montage, avec un rechargement explicite (après un calcul,
 * ou « Réessayer »). `reload` renvoie les données fraîches, ou `null` si le chargement échoue.
 */
export function useModelsOverview() {
  const [state, setState] = useState<OverviewState>({ status: "loading", data: null })
  const mounted = useRef(true)

  // Rechargement demandé par l'utilisateur ou après un calcul (jamais appelé pendant le montage).
  const reload = useCallback(async (): Promise<ModelsOverview | null> => {
    setState(current => ({ status: "loading", data: current.data }))
    try {
      const data = await fetchModelsOverview()
      if (mounted.current) setState({ status: "ready", data })
      return data
    } catch (error) {
      console.error("Chargement des modèles impossible :", error)
      if (mounted.current) setState(current => ({ status: "error", data: current.data }))
      return null
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    fetchModelsOverview()
      .then(data => { if (mounted.current) setState({ status: "ready", data }) })
      .catch(error => {
        console.error("Chargement des modèles impossible :", error)
        if (mounted.current) setState(current => ({ status: "error", data: current.data }))
      })
    return () => { mounted.current = false }
  }, [])

  return { state, reload }
}
