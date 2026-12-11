import { useCallback, useEffect, useRef, useState } from "react"
import { useAuth } from "@/contexts/auth-context"

export const DRAFT_PREFIX = "predistock-draft:"
const PREFIX = DRAFT_PREFIX
export const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
export const SAVE_DELAY_MS = 300
/** Jamais de secret dans un brouillon, même si un formulaire en contient un. */
const SENSITIVE_KEY = /password|token|secret/i

/** Replacer / reviver JSON : écarte les clés sensibles à l'écriture comme à la relecture. */
export function withoutSensitive(key: string, value: unknown): unknown {
  return SENSITIVE_KEY.test(key) ? undefined : value
}

/** Supprime tous les brouillons (déconnexion, session perdue). Sans effet si le stockage est indisponible. */
export function clearAllFormDrafts(): void {
  try {
    const keys: string[] = []
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index)
      if (key?.startsWith(PREFIX)) keys.push(key)
    }
    keys.forEach(key => localStorage.removeItem(key))
  } catch { /* stockage désactivé : rien à purger */ }
}

interface StoredDraft { savedAt: number; value: unknown }

interface DraftOptions<T> {
  /** Le formulaire est ouvert : le brouillon est restauré à l'ouverture puis enregistré à chaque saisie. */
  active: boolean
  /** Modification d'un enregistrement existant : pas de brouillon, celui de la création est effacé à l'ouverture. */
  editing?: boolean
  /** Rien d'utile à conserver (formulaire vierge) : le brouillon est retiré. */
  isEmpty: (value: T) => boolean
  /** Contrôle la forme d'un brouillon relu (stockage local modifiable, version précédente de l'application). */
  isValid: (value: unknown) => value is T
  /** Remet le formulaire dans l'état du brouillon. */
  restore: (value: T) => void
}

function read(key: string): StoredDraft | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "null", withoutSensitive)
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
export function useFormDraft<T>(name: string, value: T, { active, editing = false, isEmpty, isValid, restore }: DraftOptions<T>) {
  const { user } = useAuth()
  const key = user ? `${PREFIX}${user.id}:${name}` : null
  const [restoredAt, setRestoredAt] = useState<number | null>(null)
  const skipNextSave = useRef(false)
  const latest = useRef({ isEmpty, isValid, restore })
  useEffect(() => { latest.current = { isEmpty, isValid, restore } })

  // À l'ouverture : reprise du brouillon s'il existe.
  useEffect(() => {
    if (!active || !key) return
    if (editing) {
      remove(key) // l'avis de reprise est masqué en édition (voir le retour du hook)
      return
    }
    const stored = read(key)
    if (stored && latest.current.isValid(stored.value) && !latest.current.isEmpty(stored.value)) {
      skipNextSave.current = true // la valeur courante est encore celle d'avant la reprise
      latest.current.restore(stored.value)
      setRestoredAt(stored.savedAt)
    } else {
      setRestoredAt(null)
    }
  }, [active, editing, key])

  const serialized = JSON.stringify(value, withoutSensitive) ?? "null"
  useEffect(() => {
    if (!active || editing || !key) return
    if (skipNextSave.current) { skipNextSave.current = false; return }
    const timer = setTimeout(() => {
      try {
        if (latest.current.isEmpty(JSON.parse(serialized) as T)) localStorage.removeItem(key)
        else localStorage.setItem(key, `{"savedAt":${Date.now()},"value":${serialized}}`)
      } catch { /* stockage plein ou désactivé : la saisie reste à l'écran */ }
    }, SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [active, editing, key, serialized])

  /** Après un envoi réussi, ou quand l'utilisateur repart de zéro. */
  const clear = useCallback(() => { remove(key); setRestoredAt(null) }, [key])

  // Formulaire dont le parent ferme la fenêtre après un envoi réussi : le brouillon part avec elle.
  // Envoi refusé : le formulaire reste ouvert et le brouillon est conservé.
  const submitted = useRef(false)
  const currentKey = useRef(key)
  useEffect(() => { currentKey.current = key })
  useEffect(() => () => { if (submitted.current) remove(currentKey.current) }, [])
  const markSubmitted = useCallback(() => { submitted.current = true }, [])

  return { restoredAt: editing ? null : restoredAt, clear, markSubmitted }
}
