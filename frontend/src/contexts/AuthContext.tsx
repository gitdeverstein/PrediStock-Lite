import { createContext, useContext, useState, useEffect, useRef } from "react";
import api, { advanceSession, onSessionExpired } from "@/lib/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { UserService } from "@/services/api";
import { CreateUserData, User } from "@/types/types";
import { useToast } from "@/components/ui/use-toast";
import i18next from "i18next";
import type { AdminPortalResult } from "@/lib/admin-portal";

interface LoginData {
    email: string;
    password: string;
}

interface AuthContextType {
    createUser: (userData: CreateUserData) => Promise<boolean>;
    updateUser: (userId: string, userData: CreateUserData) => Promise<boolean>;
    updateProfile: (userData: Omit<Partial<User>, 'avatar'> & { avatar?: File | string | null }) => Promise<boolean>;
    isLoading: boolean;
    sessionStatus: "checking" | "authenticated" | "anonymous" | "unavailable";
    retrySession: () => void;
    verifyItem : (parameter:string, value:string) => Promise<boolean>;
    verifyItems : (nom:string, prenom:string) => Promise<boolean>;
    getUsers : () => Promise<User[]>;
    user: User | null;
    login: (loginData: LoginData) => Promise<boolean>;
    /** Connexion par le portail administrateur caché : n'ouvre une session que pour un administrateur. */
    adminLogin: (loginData: LoginData) => Promise<AdminPortalResult<{ user: User }>>;
    logout: () => Promise<boolean>;
}

function cacheUser(user: User | null): void {
    try {
        localStorage.removeItem('token');
        if (user) localStorage.setItem('user', JSON.stringify(user));
        else localStorage.removeItem('user');
    } catch {
        // Storage can be unavailable; the session still lives in the HttpOnly cookie.
    }
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [user, setUser] = useState<User | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const {toast} = useToast();

    const queryClient = useQueryClient();
    const [sessionStatus, setSessionStatus] = useState<AuthContextType['sessionStatus']>('checking');
    const [sessionAttempt, setSessionAttempt] = useState(0);
    const sessionRevision = useRef(0);

    const retrySession = () => {
        setSessionStatus('checking');
        setSessionAttempt(value => value + 1);
    };

    useEffect(() => {
        return onSessionExpired(() => {
            sessionRevision.current += 1;
            queryClient.clear();
            cacheUser(null);
            setUser(null);
            setSessionStatus('anonymous');
        });
    }, [queryClient]);

    // The cookie is authoritative, even when the local profile is missing.
    useEffect(() => {
        const controller = new AbortController();
        const revision = sessionRevision.current;
        api.get<User>('/accounts/profile/', { signal: controller.signal })
            .then(({ data: profile }) => {
                if (controller.signal.aborted || revision !== sessionRevision.current) return;
                if (!profile?.id) throw new Error(i18next.t('errors.sessionProfile'));
                cacheUser(profile);
                setUser(profile);
                setSessionStatus('authenticated');
            })
            .catch(error => {
                if (controller.signal.aborted || revision !== sessionRevision.current) return;
                if (isAxiosError(error) && error.response?.status === 401) {
                    cacheUser(null);
                    setUser(null);
                    setSessionStatus('anonymous');
                } else {
                    setSessionStatus('unavailable');
                }
            });
        return () => controller.abort();
    }, [sessionAttempt]);

    const login = async (loginData: LoginData): Promise<boolean> => {
        const revision = ++sessionRevision.current;
        advanceSession();
        queryClient.clear();
        cacheUser(null);
        setUser(null);
        setIsLoading(true);
        setSessionStatus('checking');
        try {
            const response = await UserService.Login(loginData);
            if (revision !== sessionRevision.current) return false;
            if (response.user?.id) {
                advanceSession();
                cacheUser(response.user);
                setUser(response.user);
                setSessionStatus('authenticated');
                return true;
            }
            setSessionStatus('anonymous');
            return false;
        } catch (error) {
            console.error("Erreur de connexion:", error);
            if (revision === sessionRevision.current) setSessionStatus('anonymous');
            return false;
        } finally {
            setIsLoading(false);
        }
    };

    const adminLogin = async (loginData: LoginData): Promise<AdminPortalResult<{ user: User }>> => {
        const revision = ++sessionRevision.current;
        advanceSession();
        queryClient.clear();
        cacheUser(null);
        setUser(null);
        setIsLoading(true);
        setSessionStatus('checking');
        try {
            const result = await UserService.adminPortalLogin(loginData);
            if (revision !== sessionRevision.current) return { ok: false, reason: 'unavailable', fieldErrors: {} };
            if (result.ok && result.data?.user?.id) {
                advanceSession();
                cacheUser(result.data.user);
                setUser(result.data.user);
                setSessionStatus('authenticated');
                return result;
            }
            setSessionStatus('anonymous');
            return result.ok ? { ok: false, reason: 'unavailable', fieldErrors: {} } : result;
        } finally {
            setIsLoading(false);
        }
    };

    const logout = async (): Promise<boolean> => {
        try {
            await api.post('/accounts/logout/');
        } catch (error) {
            if (!isAxiosError(error) || error.response?.status !== 401) {
                toast({ variant: 'destructive', title: i18next.t('authSession.logoutFailedTitle'), description: i18next.t('authSession.logoutFailedText') });
                return false;
            }
        }
        sessionRevision.current += 1;
        advanceSession();
        queryClient.clear();
        cacheUser(null);
        setUser(null);
        setSessionStatus('anonymous');
        toast({ title: i18next.t('authSession.logoutDoneTitle'), description: i18next.t('authSession.logoutDoneText') });
        return true;
    };

    const createUser = async (userData: CreateUserData): Promise<boolean> => {
        setIsLoading(true);
        try {
            const response = await UserService.createUser(userData)

            if (response && (response.user || response.token)) {
                // Toast is already shown by handleHttpErrors if there's a message
                // but we can add a specific one if needed, though handleHttpErrors usually handles it.
                setIsLoading(false);
                return true;
            } else {
                setIsLoading(false);
                return false;
            }
        }
        catch (error) {
            console.error("Erreur lors de la création de l'utilisateur:", error);
            setIsLoading(false);
            return false;
        }
    }

    const updateUser = async (userId: string, userData: CreateUserData): Promise<boolean> => {
        setIsLoading(true);
        try {
            const response = await UserService.updateUser(userId, userData);

            if (response) {
                setIsLoading(false);
                return true;
            } else {
                setIsLoading(false);
                return false;
            }
        } catch (error) {
            console.error("Erreur lors de la mise à jour de l'utilisateur:", error);
            setIsLoading(false);
            return false;
        }
    }

    const updateProfile = async (userData: Omit<Partial<User>, 'avatar'> & { avatar?: File | string | null }): Promise<boolean> => {
        setIsLoading(true);
        try {
            const response = await UserService.updateProfile(userData);
            if (response) {
                cacheUser(response);
                setUser(response);
                setIsLoading(false);
                return true;
            } else {
                setIsLoading(false);
                return false;
            }
        } catch (error) {
            console.error("Erreur lors de la mise à jour du profil:", error);
            setIsLoading(false);
            return false;
        }
    }
    const verifyItem = async (parameter:string, value: string) : Promise<boolean> => {
        // isLoading not set to true here to avoid global loading state on every keystroke
        try {
            return await UserService.verifyItem(parameter, value);
        } catch (error) {
            console.error("Erreur lors de la vérification:", error);
            return false;
        }
    }
    const verifyItems = async (nom:string, prenom:string) : Promise<boolean> =>{
        try {
            return await UserService.verifyItems(nom, prenom);
        } catch (error) {
            console.error("Erreur lors de la vérification:", error);
            return false;
        }
    }
    const getUsers = async (): Promise<User[]> => {
        setIsLoading(true);
        try {
            const response = await UserService.getUsers();
            setIsLoading(false);
            return response as unknown as User[];
        } catch (error) {
            console.error("Erreur lors de la récupération des utilisateurs:", error);
            setIsLoading(false);
            return [];
        }
    }
    return (
        <AuthContext.Provider value={{
            createUser,
            updateUser,
            updateProfile,
            isLoading,
            sessionStatus,
            retrySession,
            verifyItem,
            verifyItems,
            getUsers,
            user,
            login,
            adminLogin,
            logout
        }}>
            {children}
        </AuthContext.Provider>
    );
}

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error("useAuth must be used within an AuthProvider");
    }
    return context;
}
