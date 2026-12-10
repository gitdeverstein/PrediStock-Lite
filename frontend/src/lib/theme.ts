/**
 * Light / dark / system theme: pure logic, without React or DOM globals, so it can be tested with
 * node:test. The hook (src/hooks/useTheme.ts) and the anti-flash script in index.html build on it.
 */

export type ThemePreference = "light" | "dark" | "system"
export type ResolvedTheme = "light" | "dark"

export const THEME_STORAGE_KEY = "predistock:theme"
/** Settings key of the former `darkMode` flag, read once as a migration source. */
export const LEGACY_SETTINGS_KEY = "predistock-settings"
export const DARK_COLOR_SCHEME_QUERY = "(prefers-color-scheme: dark)"

/**
 * Dark theme switch. Every screen was checked with the dark palette before it shipped; setting it
 * back to false resolves every preference to light (including "system" on a dark OS) and hides the picker.
 * index.html repeats this value in its anti-flash script; tests/theme.test.cjs keeps them equal.
 */
export const DARK_THEME_ENABLED = true

const PREFERENCES: readonly ThemePreference[] = ["light", "dark", "system"]

/** Choices to show in a theme picker. */
export function availablePreferences(darkEnabled: boolean = DARK_THEME_ENABLED): ThemePreference[] {
  return darkEnabled ? [...PREFERENCES] : ["light"]
}

export function parseThemePreference(value: unknown): ThemePreference | null {
  return typeof value === "string" && (PREFERENCES as readonly string[]).includes(value)
    ? (value as ThemePreference)
    : null
}

/** `{"darkMode": true}` in the old settings becomes an explicit dark preference. */
export function preferenceFromLegacySettings(raw: string | null): ThemePreference | null {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === "object" && (parsed as Record<string, unknown>).darkMode === true) {
      return "dark"
    }
  } catch {
    // A corrupt settings entry is handled by settings-store; here it only means "no legacy value".
  }
  return null
}

type ReadableStorage = Pick<Storage, "getItem">
type WritableStorage = Pick<Storage, "setItem">

/** Never throws: blocked or corrupt storage falls back to "system". */
export function readThemePreference(storage: ReadableStorage | null | undefined): ThemePreference {
  if (!storage) return "system"
  try {
    return parseThemePreference(storage.getItem(THEME_STORAGE_KEY))
      ?? preferenceFromLegacySettings(storage.getItem(LEGACY_SETTINGS_KEY))
      ?? "system"
  } catch {
    return "system"
  }
}

/** Returns false when the browser refuses to store it; the choice still applies to this session. */
export function writeThemePreference(storage: WritableStorage | null | undefined, preference: ThemePreference): boolean {
  if (!storage) return false
  try {
    storage.setItem(THEME_STORAGE_KEY, preference)
    return true
  } catch {
    return false
  }
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
  darkEnabled: boolean = DARK_THEME_ENABLED,
): ResolvedTheme {
  if (!darkEnabled) return "light"
  if (preference === "system") return systemPrefersDark ? "dark" : "light"
  return preference
}

/** Writes the resolved theme where CSS reads it: `data-theme` and `color-scheme` on <html>. */
export function applyResolvedTheme(root: HTMLElement, theme: ResolvedTheme): void {
  root.dataset.theme = theme
  root.style.colorScheme = theme
}
