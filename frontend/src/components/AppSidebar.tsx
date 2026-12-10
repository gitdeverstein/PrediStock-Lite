import { useState } from "react"
import { NavLink, useLocation } from "react-router-dom"
import predistockLogo from "@/image/predistock.png"
import { useAuth } from "@/contexts/AuthContext"
import { ADMIN_ROLE } from "@/components/RequireAdmin"
import { Users, LayoutDashboard, Home, ShieldCheck, Package, TrendingUp, Database, Brain, Bell, Settings, FileText, BarChart3, Package2, AlertTriangle, ChevronDown, ChevronUp, Warehouse, ShoppingCart, DollarSign, RotateCcw, LineChart, ArrowLeftRight } from "lucide-react";

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarHeader,
  useSidebar,
} from "@/components/ui/sidebar"

const mainItems = [
  { title: "Tableau de bord", icon: LayoutDashboard, hasSubmenu: true },
  { title: "Produits", url: "/products", icon: Package },
  { title: "Fournisseurs", url: "/suppliers", icon: Package2 },
  { title: "Stock", url: "/stock", icon: BarChart3 },
  { title: "Entrées et sorties", url: "/product-manager", icon: Warehouse },
  { title: "Prévisions", url: "/forecasting", icon: TrendingUp },
  { title: "Alertes", url: "/alerts", icon: AlertTriangle },
]

const achatVenteItems = [
  { title: "Achats", url: "/buy-sell/achats", icon: ShoppingCart },
  { title: "Ventes", url: "/buy-sell/ventes", icon: DollarSign },
  { title: "Remboursements", url: "/buy-sell/retours", icon: RotateCcw },
  { title: "Analyse", url: "/buy-sell/analyse", icon: LineChart },
  { title: "Transactions", url: "/buy-sell/mouvements", icon: ArrowLeftRight },
]

const dataItems = [
  { title: "Gestion des données", url: "/data", icon: Database },
  { title: "Modèles IA", url: "/models", icon: Brain },
  { title: "Rapports", url: "/reports", icon: FileText },
]

const systemItems = [
  { title: "Notifications", url: "/notifications", icon: Bell },
  { title: "Paramètres", url: "/settings", icon: Settings },
]

const adminUsersItem = { title: "Comptes", url: "/admin/users", icon: Users }

export function AppSidebar() {
  const { state, isMobile, setOpen, setOpenMobile } = useSidebar()
  const { user } = useAuth()
  const isAdmin = user?.role === ADMIN_ROLE
  const location = useLocation()
  const currentPath = location.pathname
  const collapsed = !isMobile && state === "collapsed"
  const [dashboardState, setDashboardState] = useState<{path: string; open: boolean} | null>(null)
  const [achatVenteState, setAchatVenteState] = useState<{path: string; open: boolean} | null>(null)
  const openDashboard = dashboardState?.path === currentPath ? dashboardState.open : currentPath === '/dashboard' || currentPath === '/dashboard-admin'
  const openAchatVente = achatVenteState?.path === currentPath ? achatVenteState.open : currentPath.startsWith('/buy-sell/')
  const closeMobile = () => { if (isMobile) setOpenMobile(false) }

  const isActive = (path: string) => currentPath === path

  const getNavCls = ({ isActive }: { isActive: boolean }) =>
    isActive
      ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
      : "hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground"

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className={collapsed ? "p-2" : "px-4 py-5"}>
        <div className="flex items-center gap-3">
          <div className="ops-brand-mark flex size-8 shrink-0 items-center justify-center rounded-lg">
            <img 
            src={predistockLogo} 
            alt={collapsed ? "PrediStock" : ""}
            className="h-6 w-6 object-contain"
            />
          </div>
          {!collapsed && (
            <div>
              <p className="text-base font-bold tracking-tight text-sidebar-foreground">PrediStock</p>
              <p className="text-xs text-sidebar-foreground/75">Pilotage des stocks</p>
            </div>
          )}
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Opérations</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {mainItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  {item.hasSubmenu ? (
                    <>
                      {/* Bouton Dashboard */}
                      <SidebarMenuButton
                        tooltip={item.title}
                        aria-label={item.title}
                        aria-expanded={!collapsed && openDashboard}
                        aria-controls="dashboard-submenu"
                        onClick={() => {
                          if (collapsed) setOpen(true)
                          setDashboardState({ path: currentPath, open: collapsed || !openDashboard })
                        }}
                        className="flex items-center justify-between w-full"
                      >
                        <span className="flex items-center gap-2">
                          <item.icon className="h-4 w-4" />
                          {!collapsed && <span>{item.title}</span>}
                        </span>
                        {!collapsed &&
                          (openDashboard ? (
                            <ChevronUp className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          ))}
                      </SidebarMenuButton>

                      {/* Sous-menu */}
                      {openDashboard && !collapsed && (
                        <ul id="dashboard-submenu" className="ml-8 mt-1 space-y-1 text-sm">
                          <li className="gap-2 flex hover:bg-sidebar-accent text-sidebar-accent-foreground px-2 py-1 rounded-md items-center">
                            <Home className="max-h-4"/>
                            <NavLink
                              to="/dashboard"
                              end
                              onClick={closeMobile}
                              className={isActive('/dashboard') ? "font-medium underline" : ""}
                            >
                              Principal
                            </NavLink>
                          </li>
                          {isAdmin && <li className="gap-2 flex hover:bg-sidebar-accent text-sidebar-accent-foreground px-2 py-1 rounded-md items-center">
                            <ShieldCheck className="max-h-4"/>
                            <NavLink
                              to="/dashboard-admin"
                              end
                              onClick={closeMobile}
                              className={isActive('/dashboard-admin') ? "font-medium underline" : ""}
                            >
                              Administrateur
                            </NavLink>
                          </li>}
                        </ul>
                      )}
                    </>
                  ) : (
                    <SidebarMenuButton asChild tooltip={item.title}>
                      <NavLink to={item.url!} end className={getNavCls} aria-label={item.title} onClick={closeMobile}>
                        <item.icon className="h-4 w-4" />
                        {!collapsed && <span>{item.title}</span>}
                      </NavLink>
                    </SidebarMenuButton>
                  )}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* Achats & Ventes */}
        <SidebarGroup>
          <SidebarGroupLabel>Achats & Ventes</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip="Achats & Ventes"
                  aria-label="Achats & Ventes"
                  aria-expanded={!collapsed && openAchatVente}
                  aria-controls="achat-vente-submenu"
                  onClick={() => {
                    if (collapsed) setOpen(true)
                    setAchatVenteState({ path: currentPath, open: collapsed || !openAchatVente })
                  }}
                  className="flex items-center justify-between w-full"
                >
                  <span className="flex items-center gap-2">
                    <ShoppingCart className="h-4 w-4" />
                    {!collapsed && <span>Achats & Ventes</span>}
                  </span>
                  {!collapsed &&
                    (openAchatVente ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    ))}
                </SidebarMenuButton>

                {openAchatVente && !collapsed && (
                  <ul id="achat-vente-submenu" className="ml-8 mt-1 space-y-1 text-sm">
                    {achatVenteItems.map((item) => (
                      <li key={item.title} className="gap-2 flex hover:bg-sidebar-accent text-sidebar-accent-foreground px-2 py-1 rounded-md items-center">
                        <item.icon className="max-h-4 w-4" />
                        <NavLink
                          to={item.url}
                          end
                          onClick={closeMobile}
                          className={isActive(item.url) ? "font-medium" : ""}
                        >
                          {item.title}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                )}
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* Données & IA */}
        <SidebarGroup>
          <SidebarGroupLabel>Données & IA</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {dataItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild tooltip={item.title}>
                    <NavLink to={item.url} className={getNavCls} aria-label={item.title} onClick={closeMobile}>
                      <item.icon className="h-4 w-4" />
                      {!collapsed && <span>{item.title}</span>}
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* Système */}
        <SidebarGroup>
          <SidebarGroupLabel>Système</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {(isAdmin ? [...systemItems, adminUsersItem] : systemItems).map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild tooltip={item.title}>
                    <NavLink to={item.url} className={getNavCls} aria-label={item.title} onClick={closeMobile}>
                      <item.icon className="h-4 w-4" />
                      {!collapsed && <span>{item.title}</span>}
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  )
}
