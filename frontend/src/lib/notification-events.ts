/** La page Notifications annonce le nombre de non lues ; la cloche de l'en-tête l'affiche sans attendre son prochain rafraîchissement. */
export const UNREAD_NOTIFICATIONS_EVENT = "predistock:unread-notifications"

export function announceUnreadNotifications(count: number) {
  window.dispatchEvent(new CustomEvent<number>(UNREAD_NOTIFICATIONS_EVENT, { detail: count }))
}

export function onUnreadNotifications(listener: (count: number) => void): () => void {
  const handler = (event: Event) => {
    const count = (event as CustomEvent<unknown>).detail
    if (typeof count === "number" && Number.isFinite(count)) listener(count)
  }
  window.addEventListener(UNREAD_NOTIFICATIONS_EVENT, handler)
  return () => window.removeEventListener(UNREAD_NOTIFICATIONS_EVENT, handler)
}
