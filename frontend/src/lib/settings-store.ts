export interface Settings {
  darkMode: boolean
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
export const defaultSettings: Settings = {
  darkMode: false,
  themeColor: 'blue',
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
  return {
    // The application currently supports a light palette only.
    darkMode: false,
    themeColor: choice('themeColor', ['blue', 'green', 'purple', 'orange']),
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
