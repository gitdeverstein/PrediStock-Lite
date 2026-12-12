import api from "@/lib/api-client"
import { parseLlmConfig, parseLlmUsage, type LlmUsagePeriod } from "@/lib/llm-config"

const BASE = "/core/llm"

/** Services de la configuration IA (administrateurs). Chaque appel de configuration renvoie l'état masqué à jour. */
export const fetchLlmConfig = async () => parseLlmConfig((await api.get<unknown>(`${BASE}/config/`)).data)

export const saveLlmKey = async (provider: string, apiKey: string) =>
  parseLlmConfig((await api.post<unknown>(`${BASE}/config/key/`, { provider, api_key: apiKey })).data)

export const deleteLlmKey = async () => parseLlmConfig((await api.delete<unknown>(`${BASE}/config/key/`)).data)

export const refreshLlmModels = async () => parseLlmConfig((await api.post<unknown>(`${BASE}/config/refresh/`)).data)

export const selectLlmModel = async (model: string) =>
  parseLlmConfig((await api.put<unknown>(`${BASE}/config/model/`, { model })).data)

export const setLlmChat = async (enabled: boolean, acceptPrivacy: boolean) =>
  parseLlmConfig((await api.put<unknown>(`${BASE}/config/chat/`, { enabled, accept_privacy: acceptPrivacy })).data)

export const fetchLlmUsage = async (period: LlmUsagePeriod) =>
  parseLlmUsage((await api.get<unknown>(`${BASE}/usage/`, { params: { period } })).data)
