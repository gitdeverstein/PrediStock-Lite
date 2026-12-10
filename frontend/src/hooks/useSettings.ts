import { useEffect, useSyncExternalStore } from 'react'
import { getSettings, subscribeSettings, updateSettings } from '@/lib/settings-store'

export function useSettings() {
  const settings = useSyncExternalStore(subscribeSettings, getSettings, getSettings)

  useEffect(() => {
    // Ignore old dark-mode preferences until every screen supports that palette.
    document.documentElement.classList.remove('dark')
    // Theme tokens and Tailwind color aliases are both computed on the root.
    document.documentElement.classList.remove('blue', 'green', 'purple', 'orange')
    document.documentElement.classList.add(settings.themeColor)
    document.body.classList.remove('blue', 'green', 'purple', 'orange')
    // Keep theme variables together in index.css.
    for (const name of ['--primary', '--sidebar-background', '--ring']) {
      document.documentElement.style.removeProperty(name)
    }
  }, [settings.themeColor])

  return { settings, updateSettings }
}
