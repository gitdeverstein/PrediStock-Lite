import { useEffect, useSyncExternalStore } from "react"
import {
  DARK_COLOR_SCHEME_QUERY,
  DARK_THEME_ENABLED,
  THEME_STORAGE_KEY,
  applyResolvedTheme,
  readThemePreference,
  resolveTheme,
  writeThemePreference,
  type ResolvedTheme,
  type ThemePreference,
} from "@/lib/theme"

/*
 * Single source of truth for the theme: one preference shared by every subscriber and every tab,
 * resolved against the OS setting. Settings (`settings-store`) no longer carries a dark flag.
 */

let preference: ThemePreference | undefined
const listeners = new Set<() => void>()

function storage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function getPreference(): ThemePreference {
  return (preference ??= readThemePreference(storage()))
}

function notify() {
  listeners.forEach((listener) => listener())
}

function onStorage(event: StorageEvent) {
  if (event.key !== THEME_STORAGE_KEY && event.key !== null) return
  preference = readThemePreference(storage())
  notify()
}

function subscribePreference(listener: () => void) {
  if (listeners.size === 0) window.addEventListener("storage", onStorage)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener("storage", onStorage)
  }
}

function darkSchemeQuery(): MediaQueryList | null {
  return typeof window.matchMedia === "function" ? window.matchMedia(DARK_COLOR_SCHEME_QUERY) : null
}

function subscribeSystem(listener: () => void) {
  const query = darkSchemeQuery()
  query?.addEventListener("change", listener)
  return () => query?.removeEventListener("change", listener)
}

function systemPrefersDark(): boolean {
  return darkSchemeQuery()?.matches ?? false
}

/** Saves and applies a preference. Returns false if it could only be applied to this session. */
export function setThemePreference(next: ThemePreference): boolean {
  preference = next
  const persisted = writeThemePreference(storage(), next)
  notify()
  return persisted
}

export interface ThemeState {
  preference: ThemePreference
  resolvedTheme: ResolvedTheme
  darkThemeEnabled: boolean
  setPreference: (next: ThemePreference) => boolean
}

export function useTheme(): ThemeState {
  const current = useSyncExternalStore(subscribePreference, getPreference, () => "system" as const)
  const systemDark = useSyncExternalStore(subscribeSystem, systemPrefersDark, () => false)
  return {
    preference: current,
    resolvedTheme: resolveTheme(current, systemDark),
    darkThemeEnabled: DARK_THEME_ENABLED,
    setPreference: setThemePreference,
  }
}

/** Mount once near the root: keeps `data-theme` on <html> in step with the preference and the OS. */
export function useApplyTheme(): void {
  const { resolvedTheme } = useTheme()
  useEffect(() => {
    applyResolvedTheme(document.documentElement, resolvedTheme)
  }, [resolvedTheme])
}
