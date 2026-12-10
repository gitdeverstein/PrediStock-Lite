import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * Native <select> styled like Input: same border, hover, focus ring and invalid state.
 * Use it for plain value lists inside forms; it keeps the platform picker on mobile.
 */
function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base text-foreground ring-offset-background",
        "transition-[border-color,box-shadow] duration-150 ease-[var(--md-ease-standard)] hover:border-on-surface-variant",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        "aria-[invalid=true]:border-destructive disabled:cursor-not-allowed disabled:opacity-[0.38] md:text-sm",
        className
      )}
      {...props}
    />
  )
}

export { NativeSelect }
