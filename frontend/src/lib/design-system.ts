/**
 * Shared, framework-free pieces of the design system: surface levels, the Material 3 state layer
 * and keyboard helpers. Kept out of the .tsx components so they stay testable with node:test and
 * the component files only export components (Fast Refresh).
 */

/** Material 3 surface roles, lowest to highest emphasis (Tailwind colours declared in index.css). */
export const SURFACE_LEVELS = {
  surface: "bg-surface text-on-surface",
  lowest: "bg-surface-container-lowest text-on-surface",
  low: "bg-surface-container-low text-on-surface",
  container: "bg-surface-container text-on-surface",
  high: "bg-surface-container-high text-on-surface",
  highest: "bg-surface-container-highest text-on-surface",
} as const

export type SurfaceLevel = keyof typeof SURFACE_LEVELS

/** Card levels, named relative to the default card (surface-container-low, as before). */
export const CARD_LEVELS = {
  low: SURFACE_LEVELS.lowest,
  default: SURFACE_LEVELS.low,
  high: SURFACE_LEVELS.high,
  highest: SURFACE_LEVELS.highest,
} as const

export type CardLevel = keyof typeof CARD_LEVELS

/**
 * State layer: a veil of the content colour (currentColor) over the container, 8% on hover and
 * 12% when pressed, faded with the standard easing. The host needs `relative isolate`.
 */
export const STATE_LAYER =
  "before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:rounded-[inherit] before:bg-current " +
  "before:opacity-0 before:transition-opacity before:duration-150 before:ease-[var(--md-ease-standard)] " +
  "hover:before:opacity-[0.08] active:before:opacity-[0.12]"

/** Keys that activate a button-like element that is not a native <button>. */
export function isActivationKey(key: string): boolean {
  return key === "Enter" || key === " "
}

/**
 * Roving focus in a radio group: arrows move and wrap, Home/End jump to the ends.
 * Returns null for any other key so the caller lets the event through.
 */
export function rovingIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return (current + 1) % count
    case "ArrowLeft":
    case "ArrowUp":
      return (current - 1 + count) % count
    case "Home":
      return 0
    case "End":
      return count - 1
    default:
      return null
  }
}
