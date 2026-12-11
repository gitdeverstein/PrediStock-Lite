import { useSyncExternalStore } from "react"
import { isServerReachable, subscribeConnectivity } from "@/lib/connectivity"

/** `false` tant que le serveur ne répond plus ; les formulaires bloquent alors l'envoi. */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribeConnectivity, isServerReachable, () => true)
}
