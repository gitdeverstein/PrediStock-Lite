import { useState, type ReactNode } from "react"
import { Link, useNavigate } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { useTheme } from "@/hooks/useTheme"
import { useForm, type UseFormRegisterReturn } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { AlertCircle, ArrowLeft, Eye, EyeOff, LoaderCircle, ShieldCheck, UserCog, UserRound } from "lucide-react"
import "@/operations.css"
import predistockLogo from "@/image/predistock.png"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { UserService } from "@/services/api"
import { registerSchema, type RegisterFormData } from "@/lib/validations/auth"

function describedBy(id: string, error?: string, hint?: boolean): string | undefined {
  const ids = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean)
  return ids.length ? ids.join(" ") : undefined
}

function Field({ id, label, error, hint, children }: {
  id: string; label: ReactNode; error?: string; hint?: string; children: ReactNode
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-sm font-medium">{label}</Label>
      {children}
      {hint && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p id={`${id}-error`} className="ops-auth-error text-sm">{error}</p>}
    </div>
  )
}

function PasswordInput({ id, autoComplete, error, hint, registration, showLabel, hideLabel }: {
  id: string; autoComplete: string; error?: string; hint?: boolean
  registration: UseFormRegisterReturn; showLabel: string; hideLabel: string
}) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="ops-auth-password">
      <Input
        id={id}
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy(id, error, hint)}
        {...registration}
      />
      <Button
        type="button"
        variant="text"
        size="icon"
        className="ops-auth-toggle"
        aria-label={visible ? hideLabel : showLabel}
        aria-pressed={visible}
        aria-controls={id}
        onClick={() => setVisible(value => !value)}
      >
        {visible ? <EyeOff aria-hidden="true" className="h-5 w-5" /> : <Eye aria-hidden="true" className="h-5 w-5" />}
      </Button>
    </div>
  )
}

export default function Register() {
  const { t } = useTranslation()
  const { resolvedTheme } = useTheme()
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()

  const {
    register,
    handleSubmit,
    formState: { errors: formErrors },
  } = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      role: "Utilisateur",
    }
  })
  // Messages du schéma = clés i18n (register.validation.*).
  const fieldError = (message?: string) => (message ? t(message) : undefined)

  const onSubmit = async (data: RegisterFormData) => {
    setError(null)
    setIsLoading(true)

    try {
      await UserService.createUser({
        email: data.email,
        first_name: data.firstName,
        last_name: data.lastName,
        role: data.role,
        department: data.department || "",
        temporaryPassword: false,
        password: data.password,
      })

      // Redirection vers la page de connexion après la création réussie du compte
      // Remarque : La notification de succès est gérée par handleHttpErrors dans api.ts
      navigate("/login")
    } catch (err: unknown) {
      // Message du serveur s'il existe, sinon texte traduit.
      setError(err instanceof Error && err.message ? err.message : t("register.error"))
    } finally {
      setIsLoading(false)
    }
  }

  const passwordLabels = { showLabel: t("register.showPassword"), hideLabel: t("register.hidePassword") }
  const errors = {
    firstName: fieldError(formErrors.firstName?.message),
    lastName: fieldError(formErrors.lastName?.message),
    email: fieldError(formErrors.email?.message),
    department: fieldError(formErrors.department?.message),
    password: fieldError(formErrors.password?.message),
    confirmPassword: fieldError(formErrors.confirmPassword?.message),
  }

  return (
    <div className="ops-shell ops-auth">
      <aside className="ops-auth-aside" aria-label={t("login.asideLabel")}>
        <div className="ops-auth-brand">
          <img src={predistockLogo} width={40} height={40} alt="" />
          <span className="font-bold">PrediStock</span>
        </div>
        <div className="space-y-4">
          <p className="ops-auth-tagline">{t("register.asideTagline")}</p>
          <p>{t("register.asideText")}</p>
          <ul className="ops-auth-points">
            <li><UserRound aria-hidden="true" />{t("register.points.role")}</li>
            <li><UserCog aria-hidden="true" />{t("register.points.admin")}</li>
            <li><ShieldCheck aria-hidden="true" />{t("register.points.session")}</li>
          </ul>
        </div>
        <p className="text-sm">{t("login.workspace")}</p>
      </aside>
      <main className="ops-auth-main" data-login-theme={resolvedTheme}>
        <section className="ops-surface ops-auth-card" aria-labelledby="register-title">
          <Link to="/" className="mb-4 inline-flex min-h-6 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft aria-hidden="true" className="h-4 w-4" />
            {t("register.back")}
          </Link>
          <div className="ops-heading mb-4" data-enter>
            <div>
              <h1 id="register-title">{t("register.title")}</h1>
              <p className="mt-2 text-sm text-muted-foreground">{t("register.subtitle")}</p>
            </div>
          </div>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
            {error && (
              <div role="alert" className="ops-auth-alert">
                <AlertCircle aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="firstName" label={t("register.firstName")} error={errors.firstName}>
                <Input id="firstName" autoComplete="given-name" aria-invalid={Boolean(errors.firstName)}
                  aria-describedby={describedBy("firstName", errors.firstName)} {...register("firstName")} />
              </Field>
              <Field id="lastName" label={t("register.lastName")} error={errors.lastName}>
                <Input id="lastName" autoComplete="family-name" aria-invalid={Boolean(errors.lastName)}
                  aria-describedby={describedBy("lastName", errors.lastName)} {...register("lastName")} />
              </Field>
            </div>

            <Field id="email" label={t("register.email")} error={errors.email}>
              <Input id="email" type="email" autoComplete="email" placeholder={t("register.emailPlaceholder")}
                aria-invalid={Boolean(errors.email)} aria-describedby={describedBy("email", errors.email)} {...register("email")} />
            </Field>

            <Field
              id="department"
              label={<>{t("register.department")} <span className="font-normal text-muted-foreground">({t("register.optional")})</span></>}
              error={errors.department}
            >
              <Input id="department" autoComplete="organization-title" placeholder={t("register.departmentPlaceholder")}
                aria-invalid={Boolean(errors.department)} aria-describedby={describedBy("department", errors.department)}
                {...register("department")} />
            </Field>

            {/* L'inscription publique ne crée que des comptes « Utilisateur » : le rôle est fixé, pas choisi. */}
            <input type="hidden" {...register("role")} />
            <p className="flex items-center gap-2 rounded-lg bg-(--ops-faint) px-3 py-2 text-sm text-(--ops-ink)">
              <UserRound aria-hidden="true" className="h-4 w-4 shrink-0" />
              {t("register.roleNote")}
            </p>

            <Field id="password" label={t("register.password")} error={errors.password} hint={t("register.passwordHint")}>
              <PasswordInput id="password" autoComplete="new-password" error={errors.password} hint
                registration={register("password")} {...passwordLabels} />
            </Field>

            <Field id="confirmPassword" label={t("register.confirmPassword")} error={errors.confirmPassword}>
              <PasswordInput id="confirmPassword" autoComplete="new-password" error={errors.confirmPassword}
                registration={register("confirmPassword")} {...passwordLabels} />
            </Field>

            <Button type="submit" className="ops-auth-submit" disabled={isLoading} aria-busy={isLoading}>
              {isLoading ? (
                <span className="flex items-center gap-2">
                  <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin motion-reduce:animate-none" />
                  {t("register.submitting")}
                </span>
              ) : (
                t("register.submit")
              )}
            </Button>
            <p className="text-center text-sm">
              <span className="text-muted-foreground">{t("register.hasAccount")} </span>
              <Link to="/login" className="ops-product-link">{t("register.login")}</Link>
            </p>
          </form>
        </section>
      </main>
    </div>
  )
}
