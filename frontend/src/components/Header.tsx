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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useState, useEffect, type ReactNode } from "react"
import { useAuth } from "@/contexts/AuthContext"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"



export function Header({ children }: { children?: ReactNode }) {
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
        const { data } = await api.get<{ count?: number; results?: unknown[] } | unknown[]>('/notifications/?status=non%20lu', { signal: controller.signal });
        if (!stopped) setUnreadCount(Array.isArray(data) ? data.length : (data.count ?? data.results?.length ?? 0));
      } catch { /* Keep the previous count when the service is unavailable. */ }
      finally { if (!stopped) timer = setTimeout(refresh, 30000); }
    };
    void refresh();
    return () => { stopped = true; controller.abort(); clearTimeout(timer); };
  }, [user]);
  return (
    <header className="ops-topbar sticky top-0 z-30 w-full border-b">
      <div className="flex h-15 items-center gap-2 px-3 sm:px-6">
        <SidebarTrigger className="size-11" />
        <span className="hidden text-sm font-semibold text-muted-foreground sm:inline">Espace de gestion</span>
        <div className="flex-1" />
        <div className="flex items-center gap-1 sm:gap-3">
          {children}
          <Button variant="ghost" size="icon" className="relative size-11" aria-label={unreadCount ? `Notifications : ${unreadCount} non lues` : 'Notifications'} onClick={() => navigate('/notifications')}>
            <Bell className="h-5 w-5 text-muted-foreground" />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 h-4 w-4 rounded-full bg-destructive text-[10px] font-bold text-white flex items-center justify-center animate-in zoom-in duration-300">
                {unreadCount}
              </span>
            )}
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button aria-label="Menu du compte" variant="ghost" size="icon" className="size-11 rounded-full p-0">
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
                Profil
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/settings')}>
                Paramètres
              </DropdownMenuItem>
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
                {loggingOut ? 'Déconnexion…' : 'Se déconnecter'}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>

  )
}


