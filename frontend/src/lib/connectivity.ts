/**
 * Joignabilité du serveur, partagée par les deux clients API.
 *
 * `navigator.onLine` ne voit que la carte réseau : un serveur arrêté ou un réseau local coupé passent inaperçus.
 * Les clients API signalent donc chaque échec réseau (aucune réponse) et chaque réponse reçue ; hors ligne,
 * une requête légère est retentée toutes les 5 s jusqu'au retour du serveur.
 */
type Listener = () => void

const PROBE_INTERVAL_MS = 5000
const listeners = new Set<Listener>()
let reachable = typeof navigator === "undefined" ? true : navigator.onLine
let probeUrl: string | null = null
let probeTimer: ReturnType<typeof setInterval> | undefined
let watching = false

function setReachable(value: boolean) {
  if (value === reachable) return
  reachable = value
  if (value) stopProbe()
  else startProbe()
  listeners.forEach(listener => listener())
}

async function probe() {
  if (!probeUrl) return
  try {
    await fetch(probeUrl, { credentials: "include", cache: "no-store" })
    setReachable(true)
  } catch {
    /* toujours injoignable : la prochaine tentative suit */
  }
}

function startProbe() {
  if (probeTimer || !probeUrl) return
  probeTimer = setInterval(() => { void probe() }, PROBE_INTERVAL_MS)
}

function stopProbe() {
  if (probeTimer) clearInterval(probeTimer)
  probeTimer = undefined
}

/** Une requête n'a obtenu aucune réponse (réseau coupé, serveur arrêté). */
export function reportNetworkFailure(): void { setReachable(false) }

/** Le serveur a répondu, quel que soit le statut HTTP. */
export function reportServerReachable(): void { setReachable(true) }

export function isServerReachable(): boolean { return reachable }

export function subscribeConnectivity(listener: Listener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** À appeler une fois avec une adresse légère du serveur (sans effet de bord). */
export function watchConnectivity(url: string): void {
  probeUrl = url
  if (!reachable) startProbe()
  if (watching || typeof window === "undefined") return
  watching = true
  window.addEventListener("offline", () => setReachable(false))
  window.addEventListener("online", () => { void probe() })
}
