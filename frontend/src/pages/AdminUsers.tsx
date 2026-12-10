import { useCallback, useEffect, useState } from "react"
import { UserPlus, Copy, Pencil, UserX, UserCheck } from "lucide-react"
import { isAxiosError } from "axios"
import api from "@/lib/api-client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useAuth } from "@/contexts/AuthContext"
import { UserService } from "@/services/api"
import type { User } from "@/types/types"

const ROLES = ["Administrateur", "Gestionnaire de Stock", "Analyste de Données", "Utilisateur", "Invité"]

const EMPTY_FORM = { first_name: "", last_name: "", email: "", department: "", role: "Utilisateur" }

function describeError(error: unknown): string {
  if (isAxiosError(error)) {
    const body = error.response?.data as { message?: string; data?: unknown; detail?: string } | undefined
    const details = body?.data && typeof body.data === "object"
      ? Object.values(body.data as Record<string, unknown>).flat().join(" ")
      : ""
    return [body?.message ?? body?.detail, details].filter(Boolean).join(" — ") || "Action impossible."
  }
  return "Action impossible."
}

export default function AdminUsers() {
  const { user: currentUser } = useAuth()
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<User["id"] | null>(null)
  const [confirmingId, setConfirmingId] = useState<User["id"] | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [submitting, setSubmitting] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [created, setCreated] = useState<{ email: string; password?: string } | null>(null)

  const loadUsers = useCallback(async () => {
    try {
      setUsers((await UserService.getUsers()) as unknown as User[])
    } catch {
      setLoadError("Impossible de charger la liste des comptes.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    UserService.getUsers()
      .then(result => { if (!cancelled) setUsers(result as unknown as User[]) })
      .catch(() => { if (!cancelled) setLoadError("Impossible de charger la liste des comptes.") })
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
    setShowForm(open => !open || editingId !== null)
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
  }

  const closeForm = () => { setShowForm(false); setEditingId(null); setActionError(null) }

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitting(true)
    setActionError(null)
    try {
      if (editingId !== null) {
        await api.patch(`/accounts/users/${editingId}/`, form)
      } else {
        // Le backend n'accorde un rôle privilégié qu'à un administrateur connecté.
        const response = await UserService.createUser({ ...form, temporaryPassword: true }) as unknown as
          { user?: User; temporary_password?: string }
        setCreated({ email: form.email, password: response?.temporary_password })
      }
      setForm(EMPTY_FORM)
      closeForm()
      await loadUsers()
    } catch (error) {
      setActionError(describeError(error))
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
      setActionError(describeError(error))
    }
  }

  return (
    <div className="ops-page space-y-6">
      <div className="ops-heading">
        <div>
          <p className="ops-eyebrow">Administration</p>
          <h1>Comptes utilisateurs</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Créez, modifiez ou désactivez des comptes. L'inscription publique ne produit que des comptes « Utilisateur ».
          </p>
        </div>
        <Button type="button" onClick={openCreate} aria-expanded={showForm && editingId === null}>
          <UserPlus className="mr-2 h-4 w-4" aria-hidden="true" />
          Créer un compte
        </Button>
      </div>

      {created && (
        <div role="status" className="rounded-lg border p-4 text-sm">
          <p className="font-medium">Compte créé pour {created.email}.</p>
          {created.password ? (
            <p className="mt-2 flex flex-wrap items-center gap-2">
              Mot de passe temporaire (affiché une seule fois) :
              <code className="rounded bg-muted px-2 py-1">{created.password}</code>
              <Button type="button" variant="outline" size="sm"
                onClick={() => void navigator.clipboard?.writeText(created.password!)}>
                <Copy className="mr-1 h-3 w-3" aria-hidden="true" />Copier
              </Button>
            </p>
          ) : (
            <p className="mt-2">Un e-mail avec le mot de passe temporaire a été envoyé.</p>
          )}
          <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => setCreated(null)}>
            Fermer
          </Button>
        </div>
      )}

      {actionError && <p role="alert" className="rounded-lg border border-destructive p-3 text-sm text-destructive">{actionError}</p>}

      {showForm && (
        <form onSubmit={onSubmit} className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2"
          aria-label={editingId !== null ? "Modifier un compte" : "Créer un compte"}>
          <div className="space-y-2">
            <Label htmlFor="au-first">Prénom</Label>
            <Input id="au-first" required value={form.first_name} onChange={update("first_name")} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="au-last">Nom</Label>
            <Input id="au-last" required value={form.last_name} onChange={update("last_name")} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="au-email">Adresse e-mail</Label>
            <Input id="au-email" type="email" required value={form.email} onChange={update("email")} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="au-dept">Service</Label>
            <Input id="au-dept" value={form.department} onChange={update("department")} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="au-role">Rôle</Label>
            <select id="au-role" value={form.role} onChange={update("role")}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
              {ROLES.map(role => <option key={role} value={role}>{role}</option>)}
            </select>
          </div>
          <div className="flex items-end gap-2 sm:col-span-2">
            <Button type="submit" disabled={submitting}>
              {submitting ? "Enregistrement…" : editingId !== null ? "Enregistrer" : "Créer le compte"}
            </Button>
            <Button type="button" variant="ghost" onClick={closeForm}>Annuler</Button>
          </div>
        </form>
      )}

      {loading ? <p role="status">Chargement des comptes…</p>
        : loadError ? (
          <div role="alert" className="space-y-2">
            <p>{loadError}</p>
            <Button type="button" variant="outline"
              onClick={() => { setLoading(true); setLoadError(null); void loadUsers() }}>Réessayer</Button>
          </div>
        ) : (
          <div className="ops-ledger-scroller overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <caption className="sr-only">Liste des comptes</caption>
              <thead>
                <tr className="text-left">
                  <th scope="col" className="p-3">Nom</th>
                  <th scope="col" className="p-3">E-mail</th>
                  <th scope="col" className="p-3">Rôle</th>
                  <th scope="col" className="p-3">Statut</th>
                  <th scope="col" className="p-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map(account => {
                  const fullName = `${account.first_name ?? ""} ${account.last_name ?? ""}`.trim() || account.email
                  const isSelf = String(account.id) === String(currentUser?.id)
                  const inactive = account.status === "inactive"
                  return (
                    <tr key={account.id} className="border-t">
                      <td className="p-3">{fullName}{isSelf && <span className="ml-2 text-xs text-muted-foreground">(vous)</span>}</td>
                      <td className="p-3">{account.email}</td>
                      <td className="p-3">{account.role}</td>
                      <td className="p-3">{inactive ? "Désactivé" : "Actif"}</td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" variant="outline" size="sm" onClick={() => openEdit(account)}
                            aria-label={`Modifier ${fullName}`}>
                            <Pencil className="mr-1 h-3 w-3" aria-hidden="true" />Modifier
                          </Button>
                          {inactive ? (
                            <Button type="button" variant="outline" size="sm" onClick={() => void setStatus(account, "active")}
                              aria-label={`Réactiver ${fullName}`}>
                              <UserCheck className="mr-1 h-3 w-3" aria-hidden="true" />Réactiver
                            </Button>
                          ) : confirmingId === account.id ? (
                            <>
                              <Button type="button" variant="destructive" size="sm" onClick={() => void setStatus(account, "inactive")}
                                aria-label={`Confirmer la désactivation de ${fullName}`}>Confirmer</Button>
                              <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmingId(null)}>Annuler</Button>
                            </>
                          ) : (
                            <Button type="button" variant="outline" size="sm" disabled={isSelf}
                              title={isSelf ? "Vous ne pouvez pas désactiver votre propre compte" : undefined}
                              onClick={() => setConfirmingId(account.id)} aria-label={`Désactiver ${fullName}`}>
                              <UserX className="mr-1 h-3 w-3" aria-hidden="true" />Désactiver
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
                {users.length === 0 && <tr><td colSpan={5} className="p-3">Aucun compte.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
    </div>
  )
}
