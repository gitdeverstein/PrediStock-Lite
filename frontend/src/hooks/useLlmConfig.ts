import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  deleteLlmKey, fetchLlmConfig, fetchLlmUsage, refreshLlmModels, saveLlmKey, selectLlmModel, setLlmChat,
} from "@/services/llmService"
import type { LlmConfigState, LlmUsagePeriod } from "@/lib/llm-config"

export const LLM_CONFIG_KEY = ["llm-config"] as const

/** État masqué de la configuration IA. `enabled` : seulement pour un administrateur. */
export function useLlmConfig(enabled = true) {
  return useQuery({ queryKey: LLM_CONFIG_KEY, queryFn: fetchLlmConfig, enabled, staleTime: 30_000 })
}

export function useLlmUsage(period: LlmUsagePeriod) {
  return useQuery({ queryKey: ["llm-usage", period], queryFn: () => fetchLlmUsage(period), staleTime: 30_000 })
}

/** Les mutations rangent l'état renvoyé par le serveur dans le cache : aucune relecture inutile. */
export function useLlmMutations() {
  const queryClient = useQueryClient()
  const apply = (state: LlmConfigState) => { queryClient.setQueryData(LLM_CONFIG_KEY, state) }
  return {
    saveKey: useMutation({
      mutationFn: ({ provider, apiKey }: { provider: string; apiKey: string }) => saveLlmKey(provider, apiKey),
      onSuccess: state => { apply(state); void queryClient.invalidateQueries({ queryKey: ["llm-usage"] }) },
    }),
    removeKey: useMutation({ mutationFn: deleteLlmKey, onSuccess: apply }),
    refresh: useMutation({ mutationFn: refreshLlmModels, onSuccess: apply }),
    selectModel: useMutation({ mutationFn: selectLlmModel, onSuccess: apply }),
    setChat: useMutation({
      mutationFn: ({ enabled, acceptPrivacy }: { enabled: boolean; acceptPrivacy: boolean }) => setLlmChat(enabled, acceptPrivacy),
      onSuccess: apply,
    }),
  }
}
