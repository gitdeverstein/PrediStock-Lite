import * as React from "react"
import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react"
import { useTranslation } from "react-i18next"

import { useTheme } from "@/hooks/useTheme"
import { STATE_LAYER, rovingIndex } from "@/lib/design-system"
import { availablePreferences, type ThemePreference } from "@/lib/theme"
import { cn } from "@/lib/utils"

const ICONS: Record<ThemePreference, LucideIcon> = { light: Sun, dark: Moon, system: Monitor }

export interface ThemeToggleProps {
  /** Choices to offer. Defaults to what the application supports (light only until dark ships). */
  preferences?: ThemePreference[]
  /** Hide the text and keep the icons (the name stays available to assistive technology). */
  compact?: boolean
  className?: string
}

/**
 * Light / dark / system as a radio group: one tab stop, arrows (and Home/End) move and select,
 * like native radio buttons. Renders nothing when there is a single choice.
 */
export function ThemeToggle({ preferences = availablePreferences(), compact = false, className }: ThemeToggleProps) {
  const { t } = useTranslation()
  const { preference, setPreference } = useTheme()
  const refs = React.useRef<(HTMLButtonElement | null)[]>([])

  if (preferences.length < 2) return null

  const checkedIndex = Math.max(0, preferences.indexOf(preference))

  const select = (index: number) => {
    setPreference(preferences[index])
    refs.current[index]?.focus()
  }

  return (
    <div
      role="radiogroup"
      aria-label={t("ui.theme.label")}
      className={cn("inline-flex gap-0.5 rounded-md border border-outline-variant bg-surface-container p-0.5", className)}
    >
      {preferences.map((option, index) => {
        const Icon = ICONS[option]
        const checked = index === checkedIndex
        const name = t(`ui.theme.${option}`)
        return (
          <button
            key={option}
            ref={(node) => {
              refs.current[index] = node
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={compact ? name : undefined}
            title={compact ? name : undefined}
            tabIndex={checked ? 0 : -1}
            onClick={() => select(index)}
            onKeyDown={(event) => {
              const next = rovingIndex(event.key, index, preferences.length)
              if (next === null) return
              event.preventDefault()
              select(next)
            }}
            className={cn(
              "relative isolate inline-flex min-h-9 items-center justify-center gap-1.5 rounded-[calc(var(--md-radius-sm)-2px)] px-2.5 text-label",
              "text-on-surface-variant transition-[color,background-color,box-shadow] duration-150 ease-[var(--md-ease-standard)]",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              "aria-checked:bg-surface-container-lowest aria-checked:text-on-surface aria-checked:shadow-[0_0_0_1px_var(--md-outline-variant)]",
              compact && "w-9 px-0",
              STATE_LAYER
            )}
          >
            <Icon aria-hidden="true" className="size-4 shrink-0" />
            {compact ? null : <span>{name}</span>}
          </button>
        )
      })}
    </div>
  )
}
