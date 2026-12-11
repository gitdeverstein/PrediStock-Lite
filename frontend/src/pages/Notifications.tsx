import { API_ORIGIN } from "@/lib/api-client";
import { apiFetch } from "@/lib/api-client";
import { useState, useEffect, useCallback, useRef } from "react"
import { useTranslation } from "react-i18next"
import { Check, CheckCheck, RefreshCcw, Trash2 } from "lucide-react"
import { toast } from "sonner"
import "@/operations.css"
import { Button } from "@/components/ui/button"
import { OperationsHeading } from "@/components/operations/OperationsUI"
import { SegmentFilter } from "@/components/achat-vente/LedgerUI"
import { formatDateTime } from "@/components/achat-vente/format"
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal"
import { Notification } from "@/types/notification"
import { announceUnreadNotifications } from "@/lib/notification-events"

// Les notifications sont une ressource du routeur DRF `notifications` : `/api/notifications/` n'en est que la racine.
const NOTIFICATIONS_URL = `${API_ORIGIN}/api/notifications/notifications/`

const TH = "h-10 px-3 text-left align-middle text-xs font-medium text-muted-foreground whitespace-nowrap"
const TD = "px-3 py-3 align-middle"

type Filter = "all" | "unread"
type PriorityLevel = "critical" | "high" | "basic"

function priorityLevel(priority: number | string): PriorityLevel {
  const p = typeof priority === 'string' ? priority.toLowerCase() : priority
  if (p === 2 || p === 'high' || p === 'critique') return "critical"
  if (p === 1 || p === 'medium' || p === 'haute') return "high"
  return "basic"
}
const PRIORITY_TONE: Record<PriorityLevel, string> = { critical: "danger", high: "warning", basic: "neutral" }

function typeKey(type: string): "stock" | "alert" | "order" | null {
  const t = type?.toLowerCase() || ""
  if (t.includes("stock")) return "stock"
  if (t.includes("alerte")) return "alert"
  if (t.includes("commande")) return "order"
  return null
}

export default function Notifications() {
  const { t } = useTranslation()
  const [filter, setFilter] = useState<Filter>("all")
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isError, setIsError] = useState(false)
  const [toDelete, setToDelete] = useState<Notification | null>(null)
  const [markingAll, setMarkingAll] = useState(false)
  const isMounted = useRef(true)
  const isFirstLoad = useRef(true)
  const prevCriticalIds = useRef<Set<string>>(new Set())
  // Le polling vit hors du rendu : il lit la traduction courante sans relancer l'intervalle.
  const tRef = useRef(t)
  useEffect(() => { tRef.current = t }, [t])

  useEffect(() => {
    isMounted.current = true
    return () => {
      isMounted.current = false
    }
  }, [])

  const fetchNotifications = useCallback(async () => {
    try {
      const response = await apiFetch(NOTIFICATIONS_URL, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${localStorage.getItem('token')}`
        }
      })

      if (!response.ok) throw new Error("Impossible de charger les notifications.")

      const data = await response.json()
      const list = Array.isArray(data) ? data : (data.results || data.data || [])

      if (isMounted.current) {
        const newCriticalIds = new Set<string>()
        const newlyArrivedCriticals: Notification[] = []

        list.forEach((n: Notification) => {
          if (priorityLevel(n.priorite) === "critical") {
            newCriticalIds.add(n.id)
            if (!prevCriticalIds.current.has(n.id)) {
              newlyArrivedCriticals.push(n)
            }
          }
        })

        if (!isFirstLoad.current && newlyArrivedCriticals.length > 0) {
          newlyArrivedCriticals.forEach(n => toast.error(tRef.current("notificationsPage.criticalToast", { title: n.titre })))
        }

        isFirstLoad.current = false
        prevCriticalIds.current = newCriticalIds

        // Defer state updates to avoid cascading render warning
        setTimeout(() => {
          if (isMounted.current) {
            setNotifications(list)
            setIsError(false)
            setIsLoading(false)
          }
        }, 0)
      }
    } catch (err) {
      console.error("Erreur lors de la récupération des notifications:", err)
      if (isMounted.current) {
        setTimeout(() => {
          if (isMounted.current) {
            setIsError(true)
            setIsLoading(false)
          }
        }, 0)
      }
    }
  }, [])

  const handleMarkAsRead = async (id: string) => {
    try {
      const response = await apiFetch(`${NOTIFICATIONS_URL}${id}/`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({ status: "lu" })
      })

      if (response.ok) {
        setNotifications(prev => prev.map(n => n.id === id ? { ...n, status: "lu" } : n))
        toast.success(t("notificationsPage.markedRead"))
      } else {
        toast.error(t("notificationsPage.failed"))
      }
    } catch (err) {
      console.error("Error marking notification as read", err)
      toast.error(t("notificationsPage.failed"))
    }
  }

  const handleDelete = async (id: string) => {
    try {
      const response = await apiFetch(`${NOTIFICATIONS_URL}${id}/`, {
        method: "DELETE",
        headers: {
          "Authorization": `Bearer ${localStorage.getItem('token')}`
        }
      })

      if (response.ok) {
        setNotifications(prev => prev.filter(n => n.id !== id))
        toast.success(t("notificationsPage.deleted"))
      } else {
        toast.error(t("notificationsPage.failed"))
      }
    } catch (err) {
      console.error("Error deleting notification", err)
      toast.error(t("notificationsPage.failed"))
    }
  }

  const handleMarkAllAsRead = async () => {
    setMarkingAll(true)
    try {
      const response = await apiFetch(`${NOTIFICATIONS_URL}tout_marquer_lu/`, { method: "POST" })
      if (response.ok) {
        setNotifications(prev => prev.map(n => ({ ...n, status: "lu" })))
        toast.success(t("notificationsPage.markedAllRead"))
      } else {
        toast.error(t("notificationsPage.failed"))
      }
    } catch (err) {
      console.error("Error marking all notifications as read", err)
      toast.error(t("notificationsPage.failed"))
    } finally {
      setMarkingAll(false)
    }
  }

  useEffect(() => {
    fetchNotifications()
    const interval = setInterval(fetchNotifications, 30000) // Poll every 30 seconds
    return () => clearInterval(interval)
  }, [fetchNotifications])

  const filteredNotifications = filter === "all" ? notifications : notifications.filter(n => n.status === "non lu")
  const unreadCount = notifications.filter(n => n.status === "non lu").length
  useEffect(() => {
    if (!isLoading && !isError) announceUnreadNotifications(unreadCount)
  }, [unreadCount, isLoading, isError])
  const filterOptions = [
    { value: "all" as const, label: t("notificationsPage.filters.all") },
    { value: "unread" as const, label: `${t("notificationsPage.filters.unread")} (${unreadCount})` },
  ]

  return (
    <div className="ops-page space-y-6">
      <OperationsHeading title={t("notificationsPage.title")} description={t("notificationsPage.description")} actions={
        <Button variant="outlined" onClick={() => { void handleMarkAllAsRead() }} disabled={markingAll || unreadCount === 0}>
          <CheckCheck aria-hidden="true" />{t("notificationsPage.markAllRead")}
        </Button>
      } />

      <SegmentFilter value={filter} onChange={setFilter} label={t("notificationsPage.filters.label")} options={filterOptions} />

      <div className="ops-surface">
        {isLoading ? (
          <p role="status" className="p-6 text-sm text-muted-foreground">{t("notificationsPage.loading")}</p>
        ) : isError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 p-6 text-sm">
            <p>{t("notificationsPage.loadError")}</p>
            <Button variant="outlined" size="sm" onClick={() => { setIsLoading(true); setIsError(false); void fetchNotifications() }}>
              <RefreshCcw aria-hidden="true" />{t("notificationsPage.retry")}
            </Button>
          </div>
        ) : filteredNotifications.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">{t("notificationsPage.empty")}</p>
        ) : (
          <div className="ops-ledger-scroller">
            <table className="w-full text-sm">
              <caption className="sr-only">{t("notificationsPage.table")}</caption>
              <thead className="bg-(--md-surface-container-low)">
                <tr>
                  <th scope="col" className={TH}>{t("notificationsPage.columns.priority")}</th>
                  <th scope="col" className={TH}>{t("notificationsPage.columns.title")}</th>
                  <th scope="col" className={TH}>{t("notificationsPage.columns.type")}</th>
                  <th scope="col" className={TH}>{t("notificationsPage.columns.date")}</th>
                  <th scope="col" className={TH}>{t("notificationsPage.columns.status")}</th>
                  <th scope="col" className={`${TH} text-right`}>{t("notificationsPage.columns.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {filteredNotifications.map((notification) => {
                  const unread = notification.status === "non lu"
                  const level = priorityLevel(notification.priorite)
                  const type = typeKey(notification.type_notification)
                  return (
                    <tr key={notification.id} className={`border-t border-border ${unread ? "bg-(--md-primary-container)/30" : ""}`}>
                      <td className={TD}>
                        <span className="ops-pill" data-tone={PRIORITY_TONE[level]}>{t(`notificationsPage.priority.${level}`)}</span>
                      </td>
                      <td className={`${TD} min-w-64`}>
                        <p className={unread ? "font-semibold" : "font-medium"}>{notification.titre}</p>
                        <p className="line-clamp-2 text-muted-foreground">{notification.message}</p>
                      </td>
                      <td className={`${TD} whitespace-nowrap`}>
                        {type ? t(`notificationsPage.types.${type}`) : (notification.type_notification || t("notificationsPage.types.general"))}
                      </td>
                      <td className={`${TD} whitespace-nowrap text-muted-foreground`}>{formatDateTime(notification.creer_le)}</td>
                      <td className={TD}>
                        <span className="ops-pill" data-tone={unread ? "warning" : "neutral"}>
                          {unread ? t("notificationsPage.status.unread") : t("notificationsPage.status.read")}
                        </span>
                      </td>
                      <td className={`${TD} text-right`}>
                        <div className="flex justify-end gap-1">
                          {unread && (
                            <Button size="icon" variant="text" className="h-9 w-9"
                              aria-label={t("notificationsPage.markReadLabel", { title: notification.titre })}
                              title={t("notificationsPage.markRead")}
                              onClick={() => void handleMarkAsRead(notification.id)}>
                              <Check aria-hidden="true" className="h-4 w-4" />
                            </Button>
                          )}
                          <Button size="icon" variant="text" className="h-9 w-9 text-(--md-error) hover:bg-(--md-error-container)"
                            aria-label={t("notificationsPage.deleteLabel", { title: notification.titre })}
                            title={t("notificationsPage.delete")}
                            onClick={() => setToDelete(notification)}>
                            <Trash2 aria-hidden="true" className="h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <DeleteConfirmationModal
        isOpen={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={() => { if (toDelete) void handleDelete(toDelete.id); setToDelete(null) }}
        productName={toDelete?.titre ?? ""}
      />
    </div>
  )
}
