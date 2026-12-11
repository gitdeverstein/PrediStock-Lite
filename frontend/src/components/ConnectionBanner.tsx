import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"
import { WifiOff } from "lucide-react"
import { toast } from "sonner"
import { API_BASE_URL } from "@/lib/api-client"
import { watchConnectivity } from "@/lib/connectivity"
import { useOnlineStatus } from "@/hooks/useOnlineStatus"

/** Bandeau affiché tant que le serveur ne répond plus ; annonce le retour de la connexion. */
export function ConnectionBanner() {
  const { t } = useTranslation()
  const online = useOnlineStatus()
  const wasOffline = useRef(false)

  useEffect(() => { watchConnectivity(`${API_BASE_URL}/accounts/csrf/`) }, [])
  useEffect(() => {
    if (!online) wasOffline.current = true
    else if (wasOffline.current) {
      wasOffline.current = false
      toast.success(t("connection.back"))
    }
  }, [online, t])

  if (online) return null
  return (
    <div role="status" className="flex items-start gap-3 border-b border-destructive/40 bg-(--md-error-container) px-4 py-3 text-sm text-(--md-on-error-container) sm:px-6">
      <WifiOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <p><strong className="font-semibold">{t("connection.offlineTitle")}</strong> {t("connection.offlineText")}</p>
    </div>
  )
}
