import { API_ORIGIN } from "@/lib/api-client";
import api from "@/lib/api-client";
import { useNavigate } from "react-router-dom";
import { Bell } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SidebarTrigger } from "@/components/ui/sidebar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useState, useEffect, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useAuth } from "@/contexts/auth-context"
import { useTheme } from "@/hooks/useTheme"
import { availablePreferences, parseThemePreference } from "@/lib/theme"
import { onUnreadNotifications } from "@/lib/notification-events"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"

/** Theme choice inside the account menu: shown only once more than one theme is available. */
function ThemeMenuGroup() {
  const { t } = useTranslation()
  const { preference, setPreference } = useTheme()
  const choices = availablePreferences()
  if (choices.length < 2) return null
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{t("ui.theme.label")}</DropdownMenuLabel>
      <DropdownMenuRadioGroup
        value={preference}
        onValueChange={(value) => {
          const next = parseThemePreference(value)
          if (next) setPreference(next)
        }}
      >
        {choices.map((choice) => (
          <DropdownMenuRadioItem key={choice} value={choice}>
            {t(`ui.theme.${choice}`)}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </>
  )
}

export function Header({ children }: { children?: ReactNode }) {
  const { t } = useTranslation()
  const { user, logout } = useAuth()
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  const avatarUrl = user?.avatar ? (user.avatar.startsWith('http') ? user.avatar : `${API_ORIGIN}${user.avatar}`) : '';
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    document.title = user ? `Predistock - ${user.first_name} ${user.last_name}` : 'Predistock';
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    const refresh = async () => {
      try {
        // Le backend n'expose pas de filtre par statut : les non lues sont comptées ici.
        const { data } = await api.get<{ status?: string }[] | { results?: { status?: string }[] }>('/notifications/notifications/', { signal: controller.signal });
        const list = Array.isArray(data) ? data : (data.results ?? []);
        if (!stopped) setUnreadCount(list.filter((n) => n.status === 'non lu').length);
      } catch { /* Keep the previous count when the service is unavailable. */ }
      finally { if (!stopped) timer = setTimeout(refresh, 30000); }
    };
    void refresh();
    const unsubscribe = onUnreadNotifications((count) => { if (!stopped) setUnreadCount(count); });
    return () => { stopped = true; controller.abort(); clearTimeout(timer); unsubscribe(); };
  }, [user]);
  return (
    <header className="ops-topbar sticky top-0 z-30 w-full border-b">
      <div className="flex h-15 items-center gap-2 px-3 sm:px-6">
        <SidebarTrigger className="size-11" />
        <span className="hidden text-sm font-semibold text-muted-foreground sm:inline">{t("shell.workspace")}</span>
        <div className="flex-1" />
        <div className="flex items-center gap-1 sm:gap-3">
          {children}
          <Button variant="ghost" size="icon" className="relative size-11" aria-label={unreadCount ? t("shell.notificationsUnread", { count: unreadCount }) : t("shell.notifications")} onClick={() => navigate('/notifications')}>
            <Bell className="h-5 w-5 text-muted-foreground" />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 h-4 w-4 rounded-full bg-destructive text-[10px] font-bold text-destructive-foreground flex items-center justify-center animate-in zoom-in duration-300">
                {unreadCount}
              </span>
            )}
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button aria-label={t("shell.accountMenu")} variant="ghost" size="icon" className="size-11 rounded-full p-0">
                <Avatar className="h-9 w-9">
                  <AvatarImage src={avatarUrl} alt={user?.last_name} />
                  <AvatarFallback className="bg-transparent">
                    {user?.first_name?.[0]}{user?.last_name?.[0]}
                  </AvatarFallback>
                </Avatar>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 mt-2">
              <DropdownMenuLabel className="font-normal">
                <div className="flex flex-col space-y-1">
                  <p className="text-sm font-medium leading-none">{user?.first_name} {user?.last_name}</p>
                  <p className="text-xs leading-none text-muted-foreground">{user?.role}</p>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate('/profile')}>
                {t("shell.profile")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/settings')}>
                {t("shell.settings")}
              </DropdownMenuItem>
              <ThemeMenuGroup />
              <DropdownMenuSeparator />
              <DropdownMenuItem 
                className="text-destructive focus:text-destructive"
                disabled={loggingOut}
                onSelect={async (event) => {
                  event.preventDefault();
                  if (loggingOut) return;
                  setLoggingOut(true);
                  try {
                    if (await logout()) navigate('/login', { replace: true });
                  } finally { setLoggingOut(false); }
                }}
              >
                {loggingOut ? t("shell.loggingOut") : t("shell.logout")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>

  )
}


