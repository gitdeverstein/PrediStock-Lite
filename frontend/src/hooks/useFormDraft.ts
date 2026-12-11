import { useCallback, useEffect, useRef, useState } from "react"
import { useAuth } from "@/contexts/auth-context"

const PREFIX = "predistock-draft:"
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const SAVE_DELAY_MS = 300

interface StoredDraft { savedAt: number; value: unknown }

interface DraftOptions<T> {
  /** Le formulaire est ouvert : le brouillon est restauré à l'ouverture puis enregistré à chaque saisie. */
  active: boolean
  /** Rien d'utile à conserver (formulaire vierge) : le brouillon est retiré. */
  isEmpty: (value: T) => boolean
  /** Contrôle la forme d'un brouillon relu (stockage local modifiable, version précédente de l'application). */
  isValid: (value: unknown) => value is T
  /** Remet le formulaire dans l'état du brouillon. */
  restore: (value: T) => void
}

function read(key: string): StoredDraft | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "null")
    if (!raw || typeof raw !== "object" || !("savedAt" in raw) || !("value" in raw)) return null
    const savedAt = Number(raw.savedAt)
    if (!Number.isFinite(savedAt) || Date.now() - savedAt > MAX_AGE_MS) {
      localStorage.removeItem(key)
      return null
    }
    return { savedAt, value: raw.value }
  } catch {
    return null
  }
}

function remove(key: string | null) {
  if (!key) return
  try { localStorage.removeItem(key) } catch { /* stockage indisponible : rien à retirer */ }
}

/**
 * Brouillon d'un formulaire long dans le stockage du navigateur, propre à chaque utilisateur.
 * Une coupure de connexion, un rechargement ou une fermeture d'onglet ne font plus perdre la saisie.
 */
export function useFormDraft<T>(name: string, value: T, { active, isEmpty, isValid, restore }: DraftOptions<T>) {
  const { user } = useAuth()
  const key = user ? `${PREFIX}${user.id}:${name}` : null
  const [restoredAt, setRestoredAt] = useState<number | null>(null)
  const skipNextSave = useRef(false)
  const latest = useRef({ isEmpty, isValid, restore })
  useEffect(() => { latest.current = { isEmpty, isValid, restore } })

  // À l'ouverture : reprise du brouillon s'il existe.
  useEffect(() => {
    if (!active || !key) return
    const stored = read(key)
    if (stored && latest.current.isValid(stored.value) && !latest.current.isEmpty(stored.value)) {
      skipNextSave.current = true // la valeur courante est encore celle d'avant la reprise
      latest.current.restore(stored.value)
      setRestoredAt(stored.savedAt)
    } else {
      setRestoredAt(null)
    }
  }, [active, key])

  const serialized = JSON.stringify(value)
  useEffect(() => {
    if (!active || !key) return
    if (skipNextSave.current) { skipNextSave.current = false; return }
    const timer = setTimeout(() => {
      try {
        if (latest.current.isEmpty(JSON.parse(serialized) as T)) localStorage.removeItem(key)
        else localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), value: JSON.parse(serialized) }))
      } catch { /* stockage plein ou désactivé : la saisie reste à l'écran */ }
    }, SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [active, key, serialized])

  /** Après un envoi réussi, ou quand l'utilisateur repart de zéro. */
  const clear = useCallback(() => { remove(key); setRestoredAt(null) }, [key])
  return { restoredAt, clear }
}
