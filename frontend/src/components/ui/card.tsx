import * as React from "react"

import { CARD_LEVELS, STATE_LAYER, isActivationKey, type CardLevel } from "@/lib/design-system"
import { cn } from "@/lib/utils"

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Surface level: `default` is the usual card; `low`/`high`/`highest` step around it. */
  level?: CardLevel
  /**
   * Makes the whole card a selection control. "toggle" (default) is a pressed/unpressed button
   * (aria-pressed); "option" is an item of a surrounding role="listbox" (aria-selected).
   */
  selectable?: "toggle" | "option"
  selected?: boolean
  /** Called with the next state on click, Enter or Space. An option is only ever selected. */
  onSelectedChange?: (selected: boolean) => void
}

/* No shadow: elevation is reserved for popovers and dialogs; cards separate by surface and border. */
const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, level = "default", selectable, selected = false, onSelectedChange, onClick, onKeyDown, ...props }, ref) => {
    if (!selectable) {
      return (
        <div ref={ref} className={cn("rounded-lg border", CARD_LEVELS[level], className)} onClick={onClick} onKeyDown={onKeyDown} {...props} />
      )
    }

    const activate = () => onSelectedChange?.(selectable === "option" ? true : !selected)
    return (
      <div
        ref={ref}
        role={selectable === "option" ? "option" : "button"}
        aria-pressed={selectable === "toggle" ? selected : undefined}
        aria-selected={selectable === "option" ? selected : undefined}
        tabIndex={0}
        data-selected={selected || undefined}
        className={cn(
          "relative isolate cursor-pointer rounded-lg border transition-[border-color,box-shadow] duration-150 ease-[var(--md-ease-standard)]",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background",
          "data-[selected]:border-primary data-[selected]:shadow-[inset_0_0_0_1px_var(--primary)]",
          CARD_LEVELS[level],
          STATE_LAYER,
          className
        )}
        onClick={(event) => {
          onClick?.(event)
          if (!event.defaultPrevented) activate()
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event)
          if (event.defaultPrevented || event.target !== event.currentTarget || !isActivationKey(event.key)) return
          event.preventDefault()
          activate()
        }}
        {...props}
      />
    )
  }
)
Card.displayName = "Card"

const CardHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex flex-col space-y-1.5 p-6", className)}
    {...props}
  />
))
CardHeader.displayName = "CardHeader"

const CardTitle = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h3
    ref={ref}
    className={cn(
      "text-2xl font-semibold leading-none tracking-tight",
      className
    )}
    {...props}
  />
))
CardTitle.displayName = "CardTitle"

const CardDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
))
CardDescription.displayName = "CardDescription"

const CardContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn("p-6 pt-0", className)} {...props} />
))
CardContent.displayName = "CardContent"

const CardFooter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex items-center p-6 pt-0", className)}
    {...props}
  />
))
CardFooter.displayName = "CardFooter"

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent }
