import { Suspense, useCallback, useState } from "react"
import { Navigate, Outlet, useLocation } from "react-router-dom"
import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar"
import { AppSidebar } from "@/components/AppSidebar"
import { Header } from "@/components/Header"
import JobTray from "@/components/JobTray"
import Chatbot from "@/components/Chatbot"
import { useAuth } from "@/contexts/AuthContext"
import { ErrorBoundary } from "@/components/ErrorBoundary"
import { Button } from "@/components/ui/button"
import "@/operations.css"

interface LayoutProps {
  children?: React.ReactNode
}

export function Layout({ children }: LayoutProps) {
  const { user, sessionStatus, retrySession } = useAuth()
  const [activePanel, setActivePanel] = useState<"chat" | "jobs" | null>(null)
  const openJobs = useCallback((open: boolean) => setActivePanel(open ? "jobs" : null), [])
  const openChat = useCallback((open: boolean) => setActivePanel(open ? "chat" : null), [])
  const location = useLocation()
  if (sessionStatus === 'checking') return <p role="status" className="p-8 text-center">Vérification de votre session…</p>
  if (sessionStatus === 'unavailable') return <section role="alert" className="mx-auto my-12 max-w-lg space-y-4 rounded-xl border p-6">
    <h1 className="text-xl font-semibold">Vérification de session indisponible</h1>
    <p>Impossible de joindre le service. Vos données seront affichées après vérification de votre session.</p>
    <Button onClick={retrySession}>Réessayer</Button>
  </section>
  if (!user || sessionStatus === 'anonymous') return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return (
    <SidebarProvider key={user.id}>
      <div className="ops-shell flex min-h-screen w-full min-w-0 bg-background">
        <a href="#contenu-principal" className="ops-skip">Aller au contenu principal</a>
        <AppSidebar />
        <SidebarInset className="flex min-w-0 flex-col">
          <Header><JobTray open={activePanel === "jobs"} onOpenChange={openJobs} /></Header>
          <div id="contenu-principal" tabIndex={-1} className="ops-content min-w-0 flex-1 p-4 pb-28 sm:p-6 sm:pb-28">
            <ErrorBoundary key={location.pathname}>
              <Suspense fallback={<p role="status" className="p-8 text-center">Chargement de la page…</p>}>
                {children || <Outlet />}
              </Suspense>
            </ErrorBoundary>
            <Chatbot open={activePanel === "chat"} onOpenChange={openChat} />
          </div>
        </SidebarInset>
      </div>
    </SidebarProvider>
  )
}
