import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { UserPlus, Copy, Pencil, UserX, UserCheck, CheckCircle2, AlertCircle } from "lucide-react"
import { isAxiosError } from "axios"
import "@/operations.css"
import api from "@/lib/api-client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { OperationsHeading } from "@/components/operations/OperationsUI"
import { toast } from "@/components/ui/use-toast"
import { useAuth } from "@/contexts/auth-context"
import { UserService } from "@/services/api"
import type { User } from "@/types/types"

/** Valeurs de rôle attendues par le backend ; seule l'étiquette affichée est traduite. */
const ROLES = ["Administrateur", "Gestionnaire de Stock", "Analyste de Données", "Utilisateur", "Invité"] as const
const ROLE_KEYS: Record<string, string> = {
  "Administrateur": "admin",
  "Gestionnaire de Stock": "stockManager",
  "Analyste de Données": "analyst",
  "Utilisateur": "user",
  "Invité": "guest",
}

const EMPTY_FORM = { first_name: "", last_name: "", email: "", department: "", role: "Utilisateur" }

const TH = "h-10 px-3 text-left align-middle text-xs font-medium text-muted-foreground"
const TD = "px-3 py-3 align-middle"

/** Message du serveur s'il existe ; sinon null (l'appelant affiche un texte traduit). */
function describeError(error: unknown): string | null {
  if (isAxiosError(error)) {
    const body = error.response?.data as { message?: string; data?: unknown; detail?: string } | undefined
    const details = body?.data && typeof body.data === "object"
      ? Object.values(body.data as Record<string, unknown>).flat().join(" ")
      : ""
    return [body?.message ?? body?.detail, details].filter(Boolean).join(" — ") || null
  }
  // UserService (fetch) throws an Error already carrying the server message and field errors.
  return error instanceof Error && error.message ? error.message : null
}

export default function AdminUsers() {
  const { t } = useTranslation()
  const { user: currentUser } = useAuth()
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<User["id"] | null>(null)
  // Le formulaire s'affiche au-dessus du tableau : le focus y va à l'ouverture (il peut être hors écran
  // depuis une ligne basse) et revient au bouton déclencheur à la fermeture.
  const firstFieldRef = useRef<HTMLInputElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const [focusRequest, setFocusRequest] = useState(0)
  const requestFormFocus = () => {
    if (document.activeElement instanceof HTMLElement) returnFocusRef.current = document.activeElement
    setFocusRequest(n => n + 1)
  }
  useEffect(() => {
    if (focusRequest) firstFieldRef.current?.focus()
  }, [focusRequest])
  const [confirmingId, setConfirmingId] = useState<User["id"] | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [submitting, setSubmitting] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [created, setCreated] = useState<{ email: string; password?: string } | null>(null)

  const roleLabel = (role: string) => (ROLE_KEYS[role] ? t(`adminUsers.roles.${ROLE_KEYS[role]}`) : role)
  const failText = (error: unknown) => describeError(error) ?? t("adminUsers.actionError")

  const loadUsers = useCallback(async () => {
    try {
      setUsers((await UserService.getUsers()) as unknown as User[])
    } catch {
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    UserService.getUsers()
      .then(result => { if (!cancelled) setUsers(result as unknown as User[]) })
      .catch(() => { if (!cancelled) setLoadError(true) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  const update = (field: keyof typeof EMPTY_FORM) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm(current => ({ ...current, [field]: event.target.value }))

  const openCreate = () => {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setActionError(null)
    const opening = !showForm || editingId !== null
    setShowForm(opening)
    if (opening) requestFormFocus()
  }

  const openEdit = (account: User) => {
    setEditingId(account.id)
    setForm({
      first_name: account.first_name ?? "",
      last_name: account.last_name ?? "",
      email: account.email ?? "",
      department: account.department ?? "",
      role: account.role,
    })
    setActionError(null)
    setShowForm(true)
    requestFormFocus()
  }

  const closeForm = () => {
    setShowForm(false); setEditingId(null); setActionError(null)
    const trigger = returnFocusRef.current
    returnFocusRef.current = null
    if (trigger?.isConnected) requestAnimationFrame(() => trigger.focus())
  }

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitting(true)
    setActionError(null)
    try {
      if (editingId !== null) {
        await api.patch(`/accounts/users/${editingId}/`, form)
      } else {
        // Le backend n'accorde un rôle privilégié qu'à un administrateur connecté.
        // The page shows its own banner and inline error: no toast on top.
        const response = await UserService.createUser({ ...form, temporaryPassword: true }, { notifySuccess: false, notifyError: false }) as unknown as
          { user?: User; temporary_password?: string }
        setCreated({ email: form.email, password: response?.temporary_password })
      }
      setForm(EMPTY_FORM)
      closeForm()
      await loadUsers()
    } catch (error) {
      setActionError(failText(error))
    } finally {
      setSubmitting(false)
    }
  }

  const setStatus = async (account: User, status: "active" | "inactive") => {
    setActionError(null)
    try {
      await api.patch(`/accounts/users/${account.id}/`, { status })
      setConfirmingId(null)
      await loadUsers()
    } catch (error) {
      setConfirmingId(null)
      setActionError(failText(error))
    }
  }

  const copyPassword = (password: string) => {
    void navigator.clipboard?.writeText(password).then(() => toast({ title: t("adminUsers.created.copied") }))
  }

  // Un rôle inconnu du formulaire reste sélectionnable pour ne pas être écrasé à l'enregistrement.
  const roleOptions: readonly string[] = ROLES.includes(form.role as typeof ROLES[number]) ? ROLES : [...ROLES, form.role]
  const formTitle = editingId !== null ? t("adminUsers.form.editTitle") : t("adminUsers.form.createTitle")

  return (
    <div className="ops-page space-y-6">
      <OperationsHeading
        title={t("adminUsers.title")}
        description={t("adminUsers.description")}
        actions={
          <Button type="button" onClick={openCreate} aria-expanded={showForm && editingId === null}>
            <UserPlus className="mr-2 h-4 w-4" aria-hidden="true" />
            {t("adminUsers.create")}
          </Button>
        }
      />

      {created && (
        <div role="status" className="rounded-xl bg-(--md-success-container) p-4 text-sm text-(--md-on-success-container)">
          <p className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t("adminUsers.created.title", { email: created.email })}
          </p>
          {created.password ? (
            <p className="mt-2 flex flex-wrap items-center gap-2">
              {t("adminUsers.created.password")}
              <code className="rounded bg-(--md-surface-container-lowest) px-2 py-1 font-mono text-foreground">{created.password}</code>
              <Button type="button" variant="outline" size="sm" onClick={() => copyPassword(created.password ?? "")}>
                <Copy className="mr-1 h-3 w-3" aria-hidden="true" />{t("adminUsers.created.copy")}
              </Button>
            </p>
          ) : (
            <p className="mt-2">{t("adminUsers.created.emailSent")}</p>
          )}
          <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => setCreated(null)}>
            {t("adminUsers.created.close")}
          </Button>
        </div>
      )}

      {actionError && (
        <p role="alert" className="flex items-center gap-2 rounded-xl bg-(--md-error-container) p-3 text-sm text-(--md-on-error-container)">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="whitespace-pre-line">{actionError}</span>
        </p>
      )}

      {showForm && (
        <section className="ops-surface p-4 sm:p-6" aria-labelledby="admin-users-form-title">
          <h2 id="admin-users-form-title" className="mb-4 text-lg font-semibold">{formTitle}</h2>
          <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="au-first">{t("adminUsers.form.firstName")}</Label>
              <Input ref={firstFieldRef} id="au-first" required autoComplete="off" value={form.first_name} onChange={update("first_name")} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="au-last">{t("adminUsers.form.lastName")}</Label>
              <Input id="au-last" required autoComplete="off" value={form.last_name} onChange={update("last_name")} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="au-email">{t("adminUsers.form.email")}</Label>
              <Input id="au-email" type="email" required autoComplete="off" value={form.email} onChange={update("email")} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="au-dept">{t("adminUsers.form.department")}</Label>
              <Input id="au-dept" autoComplete="off" value={form.department} onChange={update("department")} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="au-role">{t("adminUsers.form.role")}</Label>
              <NativeSelect id="au-role" value={form.role} onChange={update("role")}>
                {roleOptions.map(role => <option key={role} value={role}>{roleLabel(role)}</option>)}
              </NativeSelect>
            </div>
            <div className="flex flex-wrap items-end justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="ghost" onClick={closeForm}>{t("adminUsers.form.cancel")}</Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? t("adminUsers.form.saving") : editingId !== null ? t("adminUsers.form.save") : t("adminUsers.form.submitCreate")}
              </Button>
            </div>
          </form>
        </section>
      )}

      {loading ? <p role="status" className="text-sm text-muted-foreground">{t("adminUsers.loading")}</p>
        : loadError ? (
          <div role="alert" className="ops-surface flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <p>{t("adminUsers.loadError")}</p>
            <Button type="button" variant="outline"
              onClick={() => { setLoading(true); setLoadError(false); void loadUsers() }}>{t("adminUsers.retry")}</Button>
          </div>
        ) : users.length === 0 ? (
          <p className="ops-surface p-6 text-center text-sm text-muted-foreground">{t("adminUsers.empty")}</p>
        ) : (
          <div className="ops-surface ops-ledger-scroller">
            <table className="w-full text-sm">
              <caption className="sr-only">{t("adminUsers.tableCaption")}</caption>
              <thead className="bg-(--md-surface-container-low)">
                <tr>
                  <th scope="col" className={TH}>{t("adminUsers.columns.name")}</th>
                  <th scope="col" className={TH}>{t("adminUsers.columns.email")}</th>
                  <th scope="col" className={TH}>{t("adminUsers.columns.role")}</th>
                  <th scope="col" className={TH}>{t("adminUsers.columns.status")}</th>
                  <th scope="col" className={`${TH} text-right`}>{t("adminUsers.columns.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {users.map(account => {
                  const fullName = `${account.first_name ?? ""} ${account.last_name ?? ""}`.trim() || account.email
                  const isSelf = String(account.id) === String(currentUser?.id)
                  const inactive = account.status === "inactive"
                  return (
                    <tr key={account.id} className="border-t border-border">
                      <td className={`${TD} whitespace-nowrap font-medium`}>
                        {fullName}
                        {isSelf && <span className="ml-2 text-xs font-normal text-muted-foreground">{t("adminUsers.self")}</span>}
                      </td>
                      <td className={`${TD} text-muted-foreground`}>{account.email}</td>
                      <td className={TD}>{roleLabel(account.role)}</td>
                      <td className={TD}>
                        <span className="ops-pill" data-tone={inactive ? "neutral" : "success"}>
                          {inactive ? t("adminUsers.status.inactive") : t("adminUsers.status.active")}
                        </span>
                      </td>
                      <td className={TD}>
                        <div className="flex justify-end gap-2 whitespace-nowrap">
                          <Button type="button" variant="outline" size="sm" onClick={() => openEdit(account)}
                            aria-label={t("adminUsers.actions.editLabel", { name: fullName })}>
                            <Pencil className="mr-1 h-3 w-3" aria-hidden="true" />{t("adminUsers.actions.edit")}
                          </Button>
                          {inactive ? (
                            <Button type="button" variant="outline" size="sm" onClick={() => void setStatus(account, "active")}
                              aria-label={t("adminUsers.actions.reactivateLabel", { name: fullName })}>
                              <UserCheck className="mr-1 h-3 w-3" aria-hidden="true" />{t("adminUsers.actions.reactivate")}
                            </Button>
                          ) : confirmingId === account.id ? (
                            <>
                              <Button type="button" variant="destructive" size="sm" onClick={() => void setStatus(account, "inactive")}
                                aria-label={t("adminUsers.actions.confirmLabel", { name: fullName })}>
                                {t("adminUsers.actions.confirm")}
                              </Button>
                              <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmingId(null)}>
                                {t("adminUsers.actions.cancel")}
                              </Button>
                            </>
                          ) : (
                            <Button type="button" variant="outline" size="sm" disabled={isSelf}
                              title={isSelf ? t("adminUsers.actions.selfHint") : undefined}
                              onClick={() => setConfirmingId(account.id)}
                              aria-label={t("adminUsers.actions.deactivateLabel", { name: fullName })}>
                              <UserX className="mr-1 h-3 w-3" aria-hidden="true" />{t("adminUsers.actions.deactivate")}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
    </div>
  )
}
