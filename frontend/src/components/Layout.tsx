import { Suspense, useCallback, useState } from "react"
import { Navigate, Outlet, useLocation } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { AppSidebar } from "@/components/AppSidebar"
import { Header } from "@/components/Header"
import JobTray from "@/components/JobTray"
import Chatbot from "@/components/Chatbot"
import { useAuth } from "@/contexts/auth-context"
import { ErrorBoundary } from "@/components/ErrorBoundary"
import { Button } from "@/components/ui/button"
import { AppShell } from "@/layouts/AppShell"
import { ConnectionBanner } from "@/components/ConnectionBanner"

interface LayoutProps {
  children?: React.ReactNode
}

export function Layout({ children }: LayoutProps) {
  const { t } = useTranslation()
  const { user, sessionStatus, retrySession } = useAuth()
  const [activePanel, setActivePanel] = useState<"chat" | "jobs" | null>(null)
  const openJobs = useCallback((open: boolean) => setActivePanel(open ? "jobs" : null), [])
  const openChat = useCallback((open: boolean) => setActivePanel(open ? "chat" : null), [])
  const location = useLocation()
  if (sessionStatus === 'checking') return <p role="status" className="p-8 text-center text-on-surface-variant">{t("shell.checkingSession")}</p>
  if (sessionStatus === 'unavailable') return <section role="alert" className="mx-auto my-12 max-w-lg space-y-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-6">
    <h1 className="text-title font-semibold">{t("shell.sessionUnavailable.title")}</h1>
    <p className="text-on-surface-variant">{t("shell.sessionUnavailable.text")}</p>
    <Button onClick={retrySession}>{t("shell.sessionUnavailable.retry")}</Button>
  </section>
  if (!user || sessionStatus === 'anonymous') return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return (
    <AppShell
      key={user.id}
      sidebar={<AppSidebar />}
      header={<div className="sticky top-0 z-30"><Header><JobTray open={activePanel === "jobs"} onOpenChange={openJobs} /></Header><ConnectionBanner /></div>}
      overlay={<Chatbot open={activePanel === "chat"} onOpenChange={openChat} />}
    >
      <ErrorBoundary key={location.pathname}>
        <Suspense fallback={<p role="status" className="p-8 text-center text-on-surface-variant">{t("shell.loadingPage")}</p>}>
          {children || <Outlet />}
        </Suspense>
      </ErrorBoundary>
    </AppShell>
  )
}
