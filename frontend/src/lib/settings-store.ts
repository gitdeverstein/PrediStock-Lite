// Light/dark lives in src/lib/theme.ts (key "predistock:theme"); a former `darkMode` value is read
// there once as a migration source and dropped from these settings on the next save.
export interface Settings {
  schemaVersion: number
  themeColor: string
  language: string
  companyName: string
  timezone: string
  dateFormat: string
  currency: string
  twoFactorAuth: boolean
  criticalAlerts: boolean
  autoBackup: boolean
}

export const SETTINGS_KEY = 'predistock-settings'
/** 2: teal accent added as the default (see normalizeSettings). */
export const SETTINGS_SCHEMA_VERSION = 2
export const ACCENT_COLORS = ['teal', 'blue', 'green', 'purple', 'orange'] as const
export const defaultSettings: Settings = {
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  themeColor: 'teal',
  language: 'fr',
  companyName: 'Predistock Inc.',
  timezone: 'utc',
  dateFormat: 'dmy',
  currency: 'usd',
  twoFactorAuth: false,
  criticalAlerts: true,
  autoBackup: true,
}

export function normalizeSettings(value: unknown): Settings {
  const input = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {}
  const choice = (key: keyof Settings, values: string[]): string =>
    typeof input[key] === 'string' && values.includes(input[key] as string)
      ? input[key] as string : String(defaultSettings[key])
  let themeColor = choice('themeColor', [...ACCENT_COLORS])
  // Before version 2, "blue" was the default and the application shell ignored it (it kept its own
  // teal palette). Move that value to the new teal default once; a later explicit "blue" is kept.
  if (input.schemaVersion !== SETTINGS_SCHEMA_VERSION && themeColor === 'blue') themeColor = 'teal'
  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    themeColor,
    language: choice('language', ['fr', 'en']),
    companyName: typeof input.companyName === 'string' ? input.companyName : defaultSettings.companyName,
    timezone: choice('timezone', ['utc', 'est', 'pst', 'cet']),
    dateFormat: choice('dateFormat', ['mdy', 'dmy', 'ymd']),
    currency: choice('currency', ['usd', 'eur', 'mga']),
    twoFactorAuth: typeof input.twoFactorAuth === 'boolean' ? input.twoFactorAuth : defaultSettings.twoFactorAuth,
    criticalAlerts: typeof input.criticalAlerts === 'boolean' ? input.criticalAlerts : defaultSettings.criticalAlerts,
    autoBackup: typeof input.autoBackup === 'boolean' ? input.autoBackup : defaultSettings.autoBackup,
  }
}

export function readSettings(): Settings {
  try {
    return normalizeSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null'))
  } catch {
    return { ...defaultSettings }
  }
}

let current: Settings | undefined
const listeners = new Set<() => void>()
export function getSettings(): Settings {
  return current ??= readSettings()
}

function onStorage(event: StorageEvent) {
  if (event.key !== SETTINGS_KEY && event.key !== null) return
  current = readSettings()
  listeners.forEach(listener => listener())
}

export function subscribeSettings(listener: () => void) {
  if (listeners.size === 0) window.addEventListener('storage', onStorage)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener('storage', onStorage)
  }
}

export function updateSettings(changes: Partial<Settings>): boolean {
  current = normalizeSettings({ ...getSettings(), ...changes })
  let persisted = true
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(current))
  } catch {
    persisted = false
  }
  listeners.forEach(listener => listener())
  return persisted
}
