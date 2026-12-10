import * as React from "react"

import { SURFACE_LEVELS, type SurfaceLevel } from "@/lib/design-system"
import { cn } from "@/lib/utils"

type SurfaceOwnProps<E extends React.ElementType> = {
  /** Element to render: `section`, `aside`, `li`, a router Link… Defaults to `div`. */
  as?: E
  /** Material 3 surface role, from `surface` (page) to `highest` (most emphasis). */
  level?: SurfaceLevel
  /** Draws the `outline-variant` border used to separate surfaces of close tones. */
  bordered?: boolean
  /** Corner radius from the shape tokens. */
  radius?: "none" | "sm" | "md" | "lg" | "xl"
  className?: string
}

export type SurfaceProps<E extends React.ElementType = "div"> = SurfaceOwnProps<E> &
  Omit<React.ComponentPropsWithRef<E>, keyof SurfaceOwnProps<E>>

const RADIUS = {
  none: "",
  sm: "rounded-[var(--md-radius-sm)]",
  md: "rounded-[var(--md-radius-md)]",
  lg: "rounded-[var(--md-radius-lg)]",
  xl: "rounded-[var(--md-radius-xl)]",
} as const

/**
 * A tonal surface: hierarchy comes from the surface level, not from shadows. Text colour follows
 * the level (`on-surface`), so content stays legible in light and dark.
 */
export function Surface<E extends React.ElementType = "div">({
  as,
  level = "container",
  bordered = false,
  radius = "md",
  className,
  ...props
}: SurfaceProps<E>) {
  const Component: React.ElementType = as ?? "div"
  return (
    <Component
      className={cn(SURFACE_LEVELS[level], RADIUS[radius], bordered && "border border-outline-variant", className)}
      {...props}
    />
  )
}
