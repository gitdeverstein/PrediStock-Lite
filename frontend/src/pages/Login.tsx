import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import "@/operations.css"
import { Eye, EyeOff, AlertCircle, Moon, Sun, PackageCheck, TrendingUp, ShieldCheck } from "lucide-react";
import { LoginData } from "@/types/login"
import { useAuth } from "@/contexts/AuthContext"
import { loginSchema, type LoginFormData } from "@/lib/validations/auth"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import predistockLogo from "@/image/predistock.png";

// Generic error message for security (prevents user enumeration)
const GENERIC_LOGIN_ERROR = "Adresse e-mail ou mot de passe incorrect.";
const LOGIN_THEME_KEY = "predistock:login-theme";
type LoginTheme = "light" | "dark";

function readLoginTheme(): LoginTheme {
  try {
    return window.localStorage.getItem(LOGIN_THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export default function Connexion() {
  const [theme, setTheme] = useState<LoginTheme>(readLoginTheme)
  const isDark = theme === "dark"
  const [showPassword, setShowPassword] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [loginError, setLoginError] = useState<string | null>(null)
  const navigate = useNavigate()
  const { login } = useAuth()

  const toggleTheme = () => {
    const nextTheme = isDark ? "light" : "dark"
    setTheme(nextTheme)
    try {
      window.localStorage.setItem(LOGIN_THEME_KEY, nextTheme)
    } catch {
      // The toggle still works when browser storage is unavailable.
    }
  }

  const {
    register,
    handleSubmit,
    formState: { errors: formErrors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  })

  const onSubmit = async (data: LoginFormData) => {
    setLoginError(null)
    setIsLoading(true)

    try {
      const loginData: LoginData = {
        email: data.email,
        password: data.password,
      }
      // La connexion passe par le contexte d'authentification : le backend dépose
      // le token dans un cookie HttpOnly (anti-XSS) — plus de stockage dans localStorage.
      const ok = await login(loginData)
      if (ok) {
        navigate("/dashboard")
        console.log("Authentifié avec succès")
      } else {
        setLoginError(GENERIC_LOGIN_ERROR)
      }
    } catch (error) {
      console.error("Erreur de connexion:", error)
      // Display generic error message for security
      setLoginError(GENERIC_LOGIN_ERROR)
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="ops-shell ops-auth">
      <aside className="ops-auth-aside" aria-label="PrediStock">
        <div className="ops-auth-brand">
          <img src={predistockLogo} width={40} height={40} alt="" />
          <span className="font-bold">PrediStock</span>
        </div>
        <div className="space-y-4">
          <p className="ops-auth-tagline">Pilotez vos stocks</p>
          <p>Catalogue, achats, ventes et prévisions dans le même espace.</p>
          <ul className="ops-auth-points">
            <li><PackageCheck aria-hidden="true" />Niveaux de stock et alertes en temps réel</li>
            <li><TrendingUp aria-hidden="true" />Prévisions de demande par produit</li>
            <li><ShieldCheck aria-hidden="true" />Session sécurisée par cookie HttpOnly</li>
          </ul>
        </div>
        <p className="text-sm">Espace de gestion</p>
      </aside>
      <main className="ops-auth-main" data-login-theme={theme}>
        <button type="button" className="ops-auth-theme" onClick={toggleTheme}>
          {isDark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          {isDark ? "Mode clair" : "Mode sombre"}
        </button>
        <section className="ops-surface ops-auth-card" aria-labelledby="login-title">
          <div className="ops-heading mb-4" data-enter>
            <div>
              <p className="ops-eyebrow">Accès à PrediStock</p>
              <h1 id="login-title">Connexion</h1>
              <p className="mt-2 text-sm text-muted-foreground">Saisissez les identifiants de votre compte.</p>
            </div>
          </div>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
              {/* Display generic error message */}
              {loginError && (
                <div role="alert" className="ops-auth-alert">
                  <AlertCircle aria-hidden="true" />
                  <span>{loginError}</span>
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="email" className="text-sm font-medium">
                  Adresse e-mail
                </Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="username"
                  aria-invalid={!!formErrors.email}
                  aria-describedby={formErrors.email ? "email-error" : undefined}
                  placeholder="exemple@entreprise.com"
                  {...register("email")}

                />
                {formErrors.email && (
                  <p id="email-error" role="alert" className="ops-auth-error text-sm mt-1">{formErrors.email.message}</p>
                )}
              </div>

              <div className="space-y-4">
                <Label htmlFor="password" className="text-sm font-medium">
                  Mot de passe
                </Label>
                <div className="ops-auth-password">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    aria-invalid={!!formErrors.password}
                    aria-describedby={formErrors.password ? "password-error" : undefined}
                    placeholder="Entrez votre mot de passe"
                    {...register("password")}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="ops-auth-toggle"
                    aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    {showPassword ? (
                      <EyeOff className="h-6 w-6" />
                    ) : (
                      <Eye className="h-6 w-6" />
                    )}
                  </Button>
                </div>
                {formErrors.password && (
                  <p id="password-error" role="alert" className="ops-auth-error text-sm mt-1">{formErrors.password.message}</p>
                )}
              </div>

              <Button 
                type="submit" 
                className="ops-auth-submit"
                disabled={isLoading}
              >
                {isLoading ? (
                  <div className="flex items-center space-x-4">
                    <div className="w-6 h-6 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Connexion...</span>
                  </div>
                ) : (
                  "Se connecter"
                )}
              </Button>
              <div className="text-center">
                <span className="text-muted-foreground text-sm">Vous n'avez pas de compte ? </span>
                <Link
                  to="/register"
                  className="ops-product-link text-sm"
                >
                  Créez un compte
                </Link>
              </div>
            </form>
        </section>
      </main>
    </div>
  )
}
