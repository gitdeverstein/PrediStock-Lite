import api from "@/lib/api-client"
import { parseOverview, type ModelsOverview } from "@/lib/models-overview"

/** Fiabilité des prévisions pour la page « Modèles IA » : un seul appel, lecture seule. */
export async function fetchModelsOverview(): Promise<ModelsOverview> {
  const { data } = await api.get<unknown>("/forecasting/modeles/overview/")
  return parseOverview(data)
}
