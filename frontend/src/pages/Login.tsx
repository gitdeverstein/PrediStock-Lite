import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import "@/operations.css"
import { Eye, EyeOff, AlertCircle, Moon, Sun, PackageCheck, TrendingUp, ShieldCheck, LoaderCircle } from "lucide-react";
import { LoginData } from "@/types/login"
import { useAuth } from "@/contexts/AuthContext"
import { LOGIN_PASSWORD_MIN_LENGTH, loginSchema, type LoginFormData } from "@/lib/validations/auth"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import predistockLogo from "@/image/predistock.png";

// The login page keeps its own light/dark switch until the application-wide dark theme ships.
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
  const { t } = useTranslation()
  const [theme, setTheme] = useState<LoginTheme>(readLoginTheme)
  const isDark = theme === "dark"
  const [showPassword, setShowPassword] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  // A single generic message for every failure, so the form never reveals which accounts exist.
  const [loginFailed, setLoginFailed] = useState(false)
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
  const fieldError = (message?: string) => message && t(message, { min: LOGIN_PASSWORD_MIN_LENGTH })

  const onSubmit = async (data: LoginFormData) => {
    setLoginFailed(false)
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
        setLoginFailed(true)
      }
    } catch (error) {
      console.error("Erreur de connexion:", error)
      setLoginFailed(true)
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="ops-shell ops-auth">
      <aside className="ops-auth-aside" aria-label={t("login.asideLabel")}>
        <div className="ops-auth-brand">
          <img src={predistockLogo} width={40} height={40} alt="" />
          <span className="font-bold">PrediStock</span>
        </div>
        <div className="space-y-4">
          <p className="ops-auth-tagline">{t("login.tagline")}</p>
          <p>{t("login.intro")}</p>
          <ul className="ops-auth-points">
            <li><PackageCheck aria-hidden="true" />{t("login.points.stock")}</li>
            <li><TrendingUp aria-hidden="true" />{t("login.points.forecast")}</li>
            <li><ShieldCheck aria-hidden="true" />{t("login.points.session")}</li>
          </ul>
        </div>
        <p className="text-sm">{t("login.workspace")}</p>
      </aside>
      <main className="ops-auth-main" data-login-theme={theme}>
        <button type="button" className="ops-auth-theme" onClick={toggleTheme}>
          {isDark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          {isDark ? t("login.themeLight") : t("login.themeDark")}
        </button>
        <section className="ops-surface ops-auth-card" aria-labelledby="login-title">
          <div className="ops-heading mb-4" data-enter>
            <div>
              <h1 id="login-title">{t("login.title")}</h1>
              <p className="mt-2 text-sm text-muted-foreground">{t("login.subtitle")}</p>
            </div>
          </div>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
            {loginFailed && (
              <div role="alert" className="ops-auth-alert">
                <AlertCircle aria-hidden="true" />
                <span>{t("login.invalidCredentials")}</span>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="email" className="text-sm font-medium">
                {t("login.email")}
              </Label>
              <Input
                id="email"
                type="email"
                autoComplete="username"
                aria-invalid={!!formErrors.email}
                aria-describedby={formErrors.email ? "email-error" : undefined}
                placeholder={t("login.emailPlaceholder")}
                {...register("email")}
              />
              {formErrors.email && (
                <p id="email-error" role="alert" className="ops-auth-error mt-1 text-sm">{fieldError(formErrors.email.message)}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="password" className="text-sm font-medium">
                {t("login.password")}
              </Label>
              <div className="ops-auth-password">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  aria-invalid={!!formErrors.password}
                  aria-describedby={formErrors.password ? "password-error" : undefined}
                  placeholder={t("login.passwordPlaceholder")}
                  {...register("password")}
                />
                <Button
                  type="button"
                  variant="text"
                  size="icon"
                  className="ops-auth-toggle"
                  aria-label={showPassword ? t("login.hidePassword") : t("login.showPassword")}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </Button>
              </div>
              {formErrors.password && (
                <p id="password-error" role="alert" className="ops-auth-error mt-1 text-sm">{fieldError(formErrors.password.message)}</p>
              )}
            </div>

            <Button type="submit" className="ops-auth-submit" disabled={isLoading} aria-busy={isLoading}>
              {isLoading ? (
                <span className="flex items-center gap-2">
                  <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin motion-reduce:animate-none" />
                  {t("login.submitting")}
                </span>
              ) : (
                t("login.submit")
              )}
            </Button>
            <p className="text-center text-sm">
              <span className="text-muted-foreground">{t("login.noAccount")} </span>
              <Link to="/register" className="ops-product-link">
                {t("login.createAccount")}
              </Link>
            </p>
          </form>
        </section>
      </main>
    </div>
  )
}
