import { Navigate, Outlet } from "react-router-dom"
import { useAuth } from "@/contexts/auth-context"

export const ADMIN_ROLE = "Administrateur"

/**
 * Garde d'ergonomie : masque les écrans d'administration aux autres rôles.
 * La sécurité réelle reste imposée par IsApplicationAdministrator côté Django.
 */
export function RequireAdmin() {
  const { user } = useAuth()
  if (user?.role !== ADMIN_ROLE) return <Navigate to="/dashboard" replace />
  return <Outlet />
}
