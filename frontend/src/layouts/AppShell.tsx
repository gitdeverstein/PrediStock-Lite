import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import "@/operations.css"

/** Target of the skip link; pages and tests rely on this id. */
const MAIN_CONTENT_ID = "contenu-principal"

export interface AppShellProps {
  /** Navigation rail (desktop) and drawer (mobile). */
  sidebar: ReactNode
  /** Top app bar. */
  header: ReactNode
  /** Floating layers that sit over the content, such as the assistant. */
  overlay?: ReactNode
  children: ReactNode
}

/**
 * Presentational application frame: skip link, navigation, top bar and the main content region.
 * It owns no data; give it a `key` to reset the navigation state (for example per signed-in user).
 */
export function AppShell({ sidebar, header, overlay, children }: AppShellProps) {
  const { t } = useTranslation()
  return (
    <SidebarProvider>
      <div className="ops-shell flex min-h-screen w-full min-w-0 bg-background">
        <a href={`#${MAIN_CONTENT_ID}`} className="ops-skip">
          {t("shell.skipToContent")}
        </a>
        {sidebar}
        <SidebarInset className="flex min-w-0 flex-col">
          {header}
          <div id={MAIN_CONTENT_ID} tabIndex={-1} className="ops-content min-w-0 flex-1 p-4 pb-28 sm:p-6 sm:pb-28">
            {children}
            {overlay}
          </div>
        </SidebarInset>
      </div>
    </SidebarProvider>
  )
}
