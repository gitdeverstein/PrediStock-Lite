import * as React from "react"
import { Search, X } from "lucide-react"
import { useTranslation } from "react-i18next"

import { STATE_LAYER } from "@/lib/design-system"
import { cn } from "@/lib/utils"

type NativeInputProps = Omit<React.ComponentProps<"input">, "type" | "value" | "defaultValue" | "onChange" | "size">

export interface SearchBarProps extends NativeInputProps {
  /** Accessible name of the field. Required: a placeholder is not a label. Visually hidden. */
  label: string
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  /** Called on Enter with the current text. */
  onSearch?: (value: string) => void
  /** Classes for the outer search landmark (width, margins). */
  className?: string
  inputClassName?: string
}

/**
 * Search field in a role="search" landmark. Works controlled (`value`) or not (`defaultValue`).
 * A clear button appears once there is text; Escape also clears it, and focus stays in the field.
 */
export function SearchBar({
  label,
  value,
  defaultValue = "",
  onValueChange,
  onSearch,
  className,
  inputClassName,
  id,
  ref,
  onKeyDown,
  disabled,
  ...inputProps
}: SearchBarProps) {
  const { t } = useTranslation()
  const generatedId = React.useId()
  const inputId = id ?? generatedId
  const inputRef = React.useRef<HTMLInputElement | null>(null)
  const [uncontrolled, setUncontrolled] = React.useState(defaultValue)
  const current = value ?? uncontrolled

  const setRefs = React.useCallback(
    (node: HTMLInputElement | null) => {
      inputRef.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) ref.current = node
    },
    [ref]
  )

  const change = (next: string) => {
    if (value === undefined) setUncontrolled(next)
    onValueChange?.(next)
  }

  const clear = () => {
    change("")
    inputRef.current?.focus()
  }

  return (
    <div
      role="search"
      className={cn(
        "group relative flex w-full min-w-0 items-center rounded-md border border-input bg-background text-foreground",
        "transition-[border-color,box-shadow] duration-150 ease-[var(--md-ease-standard)] hover:border-on-surface-variant",
        "focus-within:border-ring focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 ring-offset-background",
        disabled && "pointer-events-none opacity-[0.38]",
        className
      )}
    >
      <label htmlFor={inputId} className="sr-only">
        {label}
      </label>
      <Search aria-hidden="true" className="pointer-events-none ml-3 size-4 shrink-0 text-muted-foreground" />
      <input
        {...inputProps}
        ref={setRefs}
        id={inputId}
        type="search"
        disabled={disabled}
        value={current}
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          onKeyDown?.(event)
          if (event.defaultPrevented) return
          if (event.key === "Escape" && current) {
            event.preventDefault()
            clear()
          } else if (event.key === "Enter") {
            onSearch?.(current)
          }
        }}
        className={cn(
          "h-10 w-full min-w-0 bg-transparent px-2.5 text-base outline-none placeholder:text-muted-foreground md:text-sm",
          "[&::-webkit-search-cancel-button]:appearance-none",
          inputClassName
        )}
      />
      {current ? (
        <button
          type="button"
          onClick={clear}
          aria-label={t("ui.searchBar.clear")}
          className={cn(
            "relative isolate mr-1 grid size-8 shrink-0 place-items-center rounded-[var(--md-radius-sm)] text-muted-foreground",
            "transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            STATE_LAYER
          )}
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      ) : null}
    </div>
  )
}
