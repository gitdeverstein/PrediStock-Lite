import { useEffect, useState, type ReactNode } from "react"
import { Navigate, useNavigate } from "react-router-dom"
import { useForm, type UseFormRegisterReturn } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { useTranslation } from "react-i18next"
import { useTheme } from "@/hooks/useTheme"
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, ShieldCheck, Users } from "lucide-react"
import "@/operations.css"
import predistockLogo from "@/image/predistock.png"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ADMIN_ROLE } from "@/components/RequireAdmin"
import { useAuth } from "@/contexts/auth-context"
import NotFound from "@/pages/NotFound"
import { UserService } from "@/services/api"
import {
  ADMIN_PASSWORD_MIN_LENGTH,
  firstErrorField,
  type AdminPortalFailure,
  type AdminPortalFieldErrors,
  type AdminPortalFormField,
} from "@/lib/admin-portal"
import {
  adminPortalLoginSchema,
  adminPortalRegisterSchema,
  type AdminPortalLoginFormData,
  type AdminPortalRegisterFormData,
} from "@/lib/validations/auth"

type PortalState = "checking" | "enabled" | "disabled" | "unavailable"
type PortalMode = "login" | "register"
type Notice = { tone: "error" | "success"; text: string }

const EMPTY_REGISTRATION: AdminPortalRegisterFormData = {
  firstName: "", lastName: "", email: "", password: "", confirmPassword: "", setupKey: "",
}

/** Page hors index : retirée des moteurs sans la signaler dans un robots.txt public. */
function useNoIndex() {
  useEffect(() => {
    const meta = document.createElement("meta")
    meta.name = "robots"
    meta.content = "noindex,nofollow"
    document.head.appendChild(meta)
    return () => meta.remove()
  }, [])
}

function describedBy(id: string, error?: string, hint?: string): string | undefined {
  const ids = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean)
  return ids.length ? ids.join(" ") : undefined
}

interface FieldProps {
  id: string
  label: string
  error?: string
  hint?: string
  children: ReactNode
}

function PortalField({ id, label, error, hint, children }: FieldProps) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-sm font-medium">{label}</Label>
      {children}
      {hint && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p id={`${id}-error`} className="ops-auth-error text-sm">{error}</p>}
    </div>
  )
}

interface PasswordInputProps {
  id: string
  autoComplete: string
  autoFocus?: boolean
  error?: string
  hint?: string
  registration: UseFormRegisterReturn
  showLabel: string
  hideLabel: string
}

function PasswordInput({ id, autoComplete, autoFocus, error, hint, registration, showLabel, hideLabel }: PasswordInputProps) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="ops-auth-password">
      <Input
        id={id}
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy(id, error, hint)}
        {...registration}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="ops-auth-toggle"
        aria-label={visible ? hideLabel : showLabel}
        aria-pressed={visible}
        aria-controls={id}
        onClick={() => setVisible(value => !value)}
      >
        {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </Button>
    </div>
  )
}

export default function AdminPortal() {
  useNoIndex()
  const { t } = useTranslation()
  const { resolvedTheme } = useTheme()
  const navigate = useNavigate()
  const { user, sessionStatus, adminLogin, logout } = useAuth()
  const [portal, setPortal] = useState<PortalState>("checking")
  const [statusAttempt, setStatusAttempt] = useState(0)
  const [mode, setMode] = useState<PortalMode>("login")
  const [notice, setNotice] = useState<Notice | null>(null)
  // Focus à placer une fois l'onglet Connexion affiché (après une création réussie).
  // Après une création réussie, le mot de passe de l'onglet Connexion reçoit le focus à son montage
  // (Radix monte le contenu d'onglet dans un rendu ultérieur : un effet passerait trop tôt).
  const [focusLoginPassword, setFocusLoginPassword] = useState(false)

  const loginForm = useForm<AdminPortalLoginFormData>({
    resolver: zodResolver(adminPortalLoginSchema),
    defaultValues: { email: "", password: "" },
  })
  const registerForm = useForm<AdminPortalRegisterFormData>({
    resolver: zodResolver(adminPortalRegisterSchema),
    defaultValues: EMPTY_REGISTRATION,
  })

  useEffect(() => {
    let active = true
    UserService.adminPortalStatus()
      .then(state => { if (active) setPortal(state) })
      .catch(() => { if (active) setPortal("unavailable") })
    return () => { active = false }
  }, [statusAttempt])

  // Messages des schémas = clés i18n ; messages du serveur = texte déjà rédigé.
  const translate = (message?: string) => {
    if (!message) return undefined
    return message.startsWith("adminPortal.") ? t(message, { min: ADMIN_PASSWORD_MIN_LENGTH }) : message
  }
  const failureText = (reason: AdminPortalFailure) => t(`adminPortal.errors.${reason}`)

  const changeMode = (value: string) => {
    if (value !== "login" && value !== "register") return
    setMode(value)
    setNotice(null)
    setFocusLoginPassword(false)
  }

  const onLogin = async (data: AdminPortalLoginFormData) => {
    setNotice(null)
    const result = await adminLogin({ email: data.email, password: data.password })
    if (result.ok) {
      navigate("/dashboard-admin", { replace: true })
      return
    }
    if (result.reason === "disabled") {
      setPortal("disabled")
      return
    }
    loginForm.setValue("password", "")
    setNotice({ tone: "error", text: failureText(result.reason) })
    // The form was unmounted while the session was checked: focus on remount, or now if it stayed.
    setFocusLoginPassword(true)
    loginForm.setFocus("password")
  }

  const onRegister = async (data: AdminPortalRegisterFormData) => {
    setNotice(null)
    const result = await UserService.adminPortalRegister({
      setup_key: data.setupKey,
      first_name: data.firstName,
      last_name: data.lastName,
      email: data.email,
      password: data.password,
      password_confirm: data.confirmPassword,
    })
    // La clé n'est gardée nulle part : vidée après chaque soumission, réussie ou non.
    registerForm.setValue("setupKey", "")

    if (result.ok) {
      registerForm.reset(EMPTY_REGISTRATION)
      loginForm.reset({ email: result.data?.email ?? data.email, password: "" })
      setMode("login")
      setNotice({ tone: "success", text: t("adminPortal.status.registered") })
      setFocusLoginPassword(true)
      return
    }
    if (result.reason === "disabled") {
      setPortal("disabled")
      return
    }

    const fieldErrors: AdminPortalFieldErrors =
      result.reason === "invalidKey" ? { setupKey: t("adminPortal.errors.invalidKey") } : result.fieldErrors
    for (const [field, message] of Object.entries(fieldErrors) as [AdminPortalFormField, string][]) {
      registerForm.setError(field, { type: "server", message })
    }
    setNotice({ tone: "error", text: failureText(result.reason) })
    const first = firstErrorField(fieldErrors)
    if (first) registerForm.setFocus(first)
  }

  if (portal === "disabled") return <NotFound />
  if (sessionStatus === "authenticated" && user?.role === ADMIN_ROLE) return <Navigate to="/dashboard-admin" replace />

  const loginErrors = loginForm.formState.errors
  const registerErrors = registerForm.formState.errors
  const passwordLabels = { showLabel: t("adminPortal.actions.showPassword"), hideLabel: t("adminPortal.actions.hidePassword") }
  const isChecking = portal === "checking" || sessionStatus === "checking"
  const signedInNonAdmin = sessionStatus === "authenticated" && user !== null && user.role !== ADMIN_ROLE

  let body: ReactNode
  if (isChecking) {
    body = <p role="status" className="text-sm text-muted-foreground">{t("adminPortal.status.checking")}</p>
  } else if (portal === "unavailable") {
    body = (
      <div className="space-y-4">
        <div role="alert" className="ops-auth-alert"><AlertCircle aria-hidden="true" /><span>{failureText("unavailable")}</span></div>
        <Button type="button" variant="outline" onClick={() => { setPortal("checking"); setStatusAttempt(value => value + 1) }}>
          {t("adminPortal.actions.retry")}
        </Button>
      </div>
    )
  } else if (signedInNonAdmin) {
    body = (
      <div className="space-y-4" role="region" aria-labelledby="admin-portal-non-admin">
        <h2 id="admin-portal-non-admin" className="text-lg font-semibold">{t("adminPortal.nonAdmin.title")}</h2>
        <p className="text-sm text-muted-foreground">{t("adminPortal.nonAdmin.text", { email: user?.email ?? "" })}</p>
        <Button type="button" className="ops-auth-submit" onClick={() => { void logout() }}>
          {t("adminPortal.actions.logout")}
        </Button>
      </div>
    )
  } else {
    body = (
      <Tabs value={mode} onValueChange={changeMode} className="space-y-6">
        <TabsList aria-label={t("adminPortal.tabsLabel")} className="grid w-full grid-cols-2 h-auto">
          <TabsTrigger value="login" className="whitespace-normal py-2">{t("adminPortal.tabs.login")}</TabsTrigger>
          <TabsTrigger value="register" className="whitespace-normal py-2">{t("adminPortal.tabs.register")}</TabsTrigger>
        </TabsList>

        <TabsContent value="login">
          <form noValidate className="space-y-5" onSubmit={loginForm.handleSubmit(onLogin)}>
            <PortalField id="admin-login-email" label={t("adminPortal.fields.email")} error={translate(loginErrors.email?.message)}>
              <Input
                id="admin-login-email"
                type="email"
                autoComplete="username"
                aria-invalid={Boolean(loginErrors.email)}
                aria-describedby={describedBy("admin-login-email", loginErrors.email?.message)}
                {...loginForm.register("email")}
              />
            </PortalField>
            <PortalField id="admin-login-password" label={t("adminPortal.fields.password")} error={translate(loginErrors.password?.message)}>
              <PasswordInput
                id="admin-login-password"
                autoComplete="current-password"
                autoFocus={focusLoginPassword}
                error={loginErrors.password?.message}
                registration={loginForm.register("password")}
                {...passwordLabels}
              />
            </PortalField>
            <Button type="submit" className="ops-auth-submit" disabled={loginForm.formState.isSubmitting}>
              {loginForm.formState.isSubmitting ? t("adminPortal.actions.loggingIn") : t("adminPortal.actions.login")}
            </Button>
          </form>
        </TabsContent>

        <TabsContent value="register">
          <form noValidate className="space-y-5" onSubmit={registerForm.handleSubmit(onRegister)}>
            <p className="text-sm text-muted-foreground">{t("adminPortal.hints.register")}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <PortalField id="admin-first-name" label={t("adminPortal.fields.firstName")} error={translate(registerErrors.firstName?.message)}>
                <Input id="admin-first-name" autoComplete="given-name" aria-invalid={Boolean(registerErrors.firstName)}
                  aria-describedby={describedBy("admin-first-name", registerErrors.firstName?.message)}
                  {...registerForm.register("firstName")} />
              </PortalField>
              <PortalField id="admin-last-name" label={t("adminPortal.fields.lastName")} error={translate(registerErrors.lastName?.message)}>
                <Input id="admin-last-name" autoComplete="family-name" aria-invalid={Boolean(registerErrors.lastName)}
                  aria-describedby={describedBy("admin-last-name", registerErrors.lastName?.message)}
                  {...registerForm.register("lastName")} />
              </PortalField>
            </div>
            <PortalField id="admin-email" label={t("adminPortal.fields.email")} error={translate(registerErrors.email?.message)}>
              <Input id="admin-email" type="email" autoComplete="email" aria-invalid={Boolean(registerErrors.email)}
                aria-describedby={describedBy("admin-email", registerErrors.email?.message)}
                {...registerForm.register("email")} />
            </PortalField>
            <PortalField id="admin-password" label={t("adminPortal.fields.password")}
              error={translate(registerErrors.password?.message)} hint={t("adminPortal.hints.password")}>
              <PasswordInput id="admin-password" autoComplete="new-password" error={registerErrors.password?.message}
                hint={t("adminPortal.hints.password")} registration={registerForm.register("password")} {...passwordLabels} />
            </PortalField>
            <PortalField id="admin-password-confirm" label={t("adminPortal.fields.confirmPassword")} error={translate(registerErrors.confirmPassword?.message)}>
              <PasswordInput id="admin-password-confirm" autoComplete="new-password" error={registerErrors.confirmPassword?.message}
                registration={registerForm.register("confirmPassword")} {...passwordLabels} />
            </PortalField>
            <PortalField id="admin-setup-key" label={t("adminPortal.fields.setupKey")}
              error={translate(registerErrors.setupKey?.message)} hint={t("adminPortal.hints.setupKey")}>
              <Input id="admin-setup-key" type="password" autoComplete="off" spellCheck={false}
                aria-invalid={Boolean(registerErrors.setupKey)}
                aria-describedby={describedBy("admin-setup-key", registerErrors.setupKey?.message, t("adminPortal.hints.setupKey"))}
                {...registerForm.register("setupKey")} />
            </PortalField>
            <Button type="submit" className="ops-auth-submit" disabled={registerForm.formState.isSubmitting}>
              {registerForm.formState.isSubmitting ? t("adminPortal.actions.registering") : t("adminPortal.actions.register")}
            </Button>
          </form>
        </TabsContent>
      </Tabs>
    )
  }

  return (
    <div className="ops-shell ops-auth">
      <aside className="ops-auth-aside" aria-label="PrediStock">
        <div className="ops-auth-brand">
          <img src={predistockLogo} width={40} height={40} alt="" />
          <span className="font-bold">PrediStock</span>
        </div>
        <div className="space-y-4">
          <p className="ops-auth-tagline">{t("adminPortal.asideTagline")}</p>
          <p>{t("adminPortal.asideText")}</p>
          <ul className="ops-auth-points">
            <li><Users aria-hidden="true" />{t("adminPortal.tabs.register")}</li>
            <li><KeyRound aria-hidden="true" />{t("adminPortal.fields.setupKey")}</li>
            <li><ShieldCheck aria-hidden="true" />{t("adminPortal.intro")}</li>
          </ul>
        </div>
        <p className="text-sm">{t("adminPortal.eyebrow")}</p>
      </aside>
      <main className="ops-auth-main" data-login-theme={resolvedTheme}>
        <section className="ops-surface ops-auth-card" aria-labelledby="admin-portal-title">
          <div className="ops-heading mb-4" data-enter>
            <div>
              <h1 id="admin-portal-title">{t("adminPortal.title")}</h1>
              <p className="mt-2 text-sm text-muted-foreground">{t("adminPortal.intro")}</p>
            </div>
          </div>
          <div aria-live="assertive" aria-atomic="true" className="mb-4 empty:hidden">
            {notice && (
              <div className={notice.tone === "error" ? "ops-auth-alert" : "ops-auth-success"}>
                {notice.tone === "error" ? <AlertCircle aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
                <span>{notice.text}</span>
              </div>
            )}
          </div>
          {body}
        </section>
      </main>
    </div>
  )
}
