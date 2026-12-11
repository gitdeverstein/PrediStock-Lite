import { createContext, useContext } from "react";
import { CreateUserData, User } from "@/types/types";
import type { AdminPortalResult } from "@/lib/admin-portal";

export interface LoginData {
    email: string;
    password: string;
}

export interface AuthContextType {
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

// Kept apart from AuthProvider so the component file only exports components (fast refresh).
export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error("useAuth must be used within an AuthProvider");
    }
    return context;
}
