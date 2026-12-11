import { useState } from "react"
import { NavLink, useLocation } from "react-router-dom"
import { useTranslation } from "react-i18next"
import predistockLogo from "@/image/predistock.png"
import { useAuth } from "@/contexts/auth-context"
import { ADMIN_ROLE } from "@/components/RequireAdmin"
import { Users, LayoutDashboard, Home, ShieldCheck, Package, TrendingUp, Database, Brain, Bell, Settings, FileText, BarChart3, Package2, ChevronDown, Warehouse, ShoppingCart, DollarSign, RotateCcw, LineChart, ArrowLeftRight, type LucideIcon } from "lucide-react";

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarHeader,
} from "@/components/ui/sidebar"
import { useSidebar } from "@/components/ui/sidebar-context"
import { cn } from "@/lib/utils"
import { DEFAULT_COMPANY_NAME, useSystemSettings } from "@/hooks/useSystemSettings"

/** `label` is a key under `nav.items` in the translation files. */
interface NavItem {
  label: string
  url: string
  icon: LucideIcon
}

const mainItems: NavItem[] = [
  { label: "products", url: "/products", icon: Package },
  { label: "suppliers", url: "/suppliers", icon: Package2 },
  { label: "stock", url: "/stock", icon: BarChart3 },
  { label: "movements", url: "/product-manager", icon: Warehouse },
  { label: "forecasting", url: "/forecasting", icon: TrendingUp },
]

const achatVenteItems: NavItem[] = [
  { label: "purchases", url: "/buy-sell/achats", icon: ShoppingCart },
  { label: "sales", url: "/buy-sell/ventes", icon: DollarSign },
  { label: "refunds", url: "/buy-sell/retours", icon: RotateCcw },
  { label: "analysis", url: "/buy-sell/analyse", icon: LineChart },
  { label: "transactions", url: "/buy-sell/mouvements", icon: ArrowLeftRight },
]

const dataItems: NavItem[] = [
  { label: "data", url: "/data", icon: Database },
  { label: "models", url: "/models", icon: Brain },
  { label: "reports", url: "/reports", icon: FileText },
]

const systemItems: NavItem[] = [
  { label: "notifications", url: "/notifications", icon: Bell },
  { label: "settings", url: "/settings", icon: Settings },
]

const adminUsersItem: NavItem = { label: "accounts", url: "/admin/users", icon: Users }

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  isActive
    ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
    : "hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground"

export function AppSidebar() {
  const { t } = useTranslation()
  const { state, isMobile, setOpen, setOpenMobile } = useSidebar()
  const companyName = useSystemSettings().data?.company_name?.trim()
  const brandSubtitle = companyName && companyName !== DEFAULT_COMPANY_NAME ? companyName : t("shell.brandTagline")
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

  const dashboardItems: NavItem[] = [
    { label: "dashboardMain", url: "/dashboard", icon: Home },
    ...(isAdmin ? [{ label: "dashboardAdmin", url: "/dashboard-admin", icon: ShieldCheck }] : []),
  ]

  /** `exact`: active only on the exact path (otherwise nested routes keep the entry active). */
  const renderLinks = (items: NavItem[], exact: boolean) => items.map((item) => {
    const label = t(`nav.items.${item.label}`)
    return (
      <SidebarMenuItem key={item.url}>
        <SidebarMenuButton asChild tooltip={label}>
          <NavLink to={item.url} end={exact} className={navLinkClass} aria-label={label} onClick={closeMobile}>
            <item.icon className="h-4 w-4" />
            {!collapsed && <span>{label}</span>}
          </NavLink>
        </SidebarMenuButton>
      </SidebarMenuItem>
    )
  })

  /** A collapsible entry: in the icon rail it reopens the sidebar, then toggles its sub-links. */
  const renderSubmenu = (id: string, labelKey: string, Icon: LucideIcon, items: NavItem[], open: boolean, toggle: (open: boolean) => void) => {
    const label = t(`nav.items.${labelKey}`)
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          tooltip={label}
          aria-expanded={!collapsed && open}
          aria-controls={id}
          onClick={() => {
            if (collapsed) setOpen(true)
            toggle(collapsed || !open)
          }}
          className="flex w-full items-center justify-between"
        >
          <span className="flex items-center gap-2">
            <Icon className="h-4 w-4" />
            <span className={cn(collapsed && "sr-only")}>{label}</span>
          </span>
          {!collapsed && (
            <ChevronDown
              aria-hidden="true"
              className={cn("h-4 w-4 transition-transform duration-200 ease-(--md-ease-standard) motion-reduce:transition-none", open && "rotate-180")}
            />
          )}
        </SidebarMenuButton>

        {open && !collapsed && (
          <SidebarMenuSub id={id}>
            {items.map((item) => (
              <SidebarMenuSubItem key={item.url}>
                <SidebarMenuSubButton asChild isActive={currentPath === item.url}>
                  <NavLink to={item.url} end onClick={closeMobile}>
                    <item.icon />
                    <span>{t(`nav.items.${item.label}`)}</span>
                  </NavLink>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            ))}
          </SidebarMenuSub>
        )}
      </SidebarMenuItem>
    )
  }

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
            <div className="min-w-0">
              <p className="text-base font-bold tracking-tight text-sidebar-foreground">PrediStock</p>
              <p className="truncate text-xs text-sidebar-foreground/75" title={brandSubtitle}>{brandSubtitle}</p>
            </div>
          )}
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>{t("nav.groups.operations")}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {renderSubmenu("dashboard-submenu", "dashboard", LayoutDashboard, dashboardItems, openDashboard,
                (open) => setDashboardState({ path: currentPath, open }))}
              {renderLinks(mainItems, true)}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>{t("nav.groups.buySell")}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {renderSubmenu("achat-vente-submenu", "buySell", ShoppingCart, achatVenteItems, openAchatVente,
                (open) => setAchatVenteState({ path: currentPath, open }))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>{t("nav.groups.dataAi")}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>{renderLinks(dataItems, false)}</SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>{t("nav.groups.system")}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>{renderLinks(isAdmin ? [...systemItems, adminUsersItem] : systemItems, false)}</SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  )
}
