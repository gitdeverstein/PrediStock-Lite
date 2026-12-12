import api from "@/lib/api-client"
import { parseLlmConfig, parseLlmOutcome, parseLlmUsage, type LlmFeature, type LlmUsagePeriod } from "@/lib/llm-config"

const BASE = "/core/llm"

/** Services de la configuration IA (administrateurs). Chaque appel de configuration renvoie l'état masqué à jour. */
export const fetchLlmConfig = async () => parseLlmConfig((await api.get<unknown>(`${BASE}/config/`)).data)

export const saveLlmKey = async (provider: string, apiKey: string) =>
  parseLlmConfig((await api.post<unknown>(`${BASE}/config/key/`, { provider, api_key: apiKey })).data)

export const deleteLlmKey = async () => parseLlmConfig((await api.delete<unknown>(`${BASE}/config/key/`)).data)

export const refreshLlmModels = async () => parseLlmConfig((await api.post<unknown>(`${BASE}/config/refresh/`)).data)

/** Affecte un modèle à un usage ; la réponse dit ce qui s'est réellement passé (redirection vers le chat, suggestions). */
export const assignLlmModel = async (model: string, feature: LlmFeature, redirectUnconfirmed: boolean) =>
  parseLlmOutcome((await api.put<unknown>(`${BASE}/config/assignment/`, { model, feature, redirect_unconfirmed: redirectUnconfirmed })).data)

export const unassignLlmFeature = async (feature: LlmFeature) =>
  parseLlmConfig((await api.delete<unknown>(`${BASE}/config/assignment/${feature}/`)).data)

/** Test de lecture d'une image générée par le serveur : consomme quelques tokens, déclenché seulement par l'administrateur. */
export const probeLlmVision = async (model: string) =>
  parseLlmOutcome((await api.post<unknown>(`${BASE}/config/probe-vision/`, { model })).data)

export const setLlmChat = async (enabled: boolean, acceptPrivacy: boolean) =>
  parseLlmConfig((await api.put<unknown>(`${BASE}/config/chat/`, { enabled, accept_privacy: acceptPrivacy })).data)

export const fetchLlmUsage = async (period: LlmUsagePeriod) =>
  parseLlmUsage((await api.get<unknown>(`${BASE}/usage/`, { params: { period } })).data)
