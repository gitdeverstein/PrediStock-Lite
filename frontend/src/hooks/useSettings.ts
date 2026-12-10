import { useEffect, useSyncExternalStore } from 'react'
import { ACCENT_COLORS, getSettings, subscribeSettings, updateSettings } from '@/lib/settings-store'

export function useSettings() {
  const settings = useSyncExternalStore(subscribeSettings, getSettings, getSettings)

  useEffect(() => {
    // Accent classes override the --md-primary* tokens; they sit on <html>, where Tailwind's colour
    // aliases are computed. Light/dark is handled separately by useTheme (data-theme).
    document.documentElement.classList.remove(...ACCENT_COLORS)
    document.documentElement.classList.add(settings.themeColor)
    document.body.classList.remove(...ACCENT_COLORS)
    // Keep theme variables together in index.css.
    for (const name of ['--primary', '--sidebar-background', '--ring']) {
      document.documentElement.style.removeProperty(name)
    }
  }, [settings.themeColor])

  return { settings, updateSettings }
}
