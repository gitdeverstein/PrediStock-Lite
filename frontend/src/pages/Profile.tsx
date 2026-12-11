import { API_ORIGIN } from "@/lib/api-client";
import { useState, useRef, type ChangeEvent, type FormEvent } from "react"
import { useTranslation } from "react-i18next"
import { Mail, Phone, MapPin, Calendar, Pencil, Save, X, Camera } from "lucide-react"
import "@/operations.css"
import { User } from "@/types/types"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { OperationsHeading } from "@/components/operations/OperationsUI"
import { formatDate } from "@/components/achat-vente/format"
import { toast } from "sonner"
import { useAuth } from "@/contexts/auth-context"

/** Rôles renvoyés par l'API → clé de libellé (les valeurs envoyées au serveur ne changent pas). */
const ROLE_KEYS: Record<string, string> = {
  "Administrateur": "admin",
  "Gestionnaire de Stock": "stockManager",
  "Analyste de Données": "analyst",
  "Utilisateur": "user",
  "Invité": "guest",
}

type TextField = "first_name" | "last_name" | "email" | "department" | "phone" | "location"

export default function Profile() {
  const { t } = useTranslation()
  const { user, updateProfile: updateProfileContext } = useAuth()
  const [isEditing, setIsEditing] = useState(false)
  const [userInfo, setUserInfo] = useState<User>(user!)
  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const baseUrl = `${API_ORIGIN}`;

  const avatarUrl = avatarPreview || (userInfo.avatar ? (userInfo.avatar.startsWith('http') ? userInfo.avatar : `${baseUrl}${userInfo.avatar}`) : undefined)

  const handleAvatarChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      setAvatarFile(file)
      const reader = new FileReader()
      reader.onloadend = () => {
        setAvatarPreview(reader.result as string)
      }
      reader.readAsDataURL(file)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const updateData: Omit<Partial<User>, 'avatar'> & { avatar?: File | string | null } = {
        first_name: userInfo.first_name,
        last_name: userInfo.last_name,
        email: userInfo.email,
        phone: userInfo.phone,
        department: userInfo.department,
        location: userInfo.location,
        biography: userInfo.biography,
        ...(avatarFile ? { avatar: avatarFile } : {}),
      };

      const success = await updateProfileContext(updateData);

      if (success) {
        setIsEditing(false);
        setAvatarFile(null);
        toast.success(t("profilePage.saved"));
      } else {
        toast.error(t("profilePage.saveFailed"));
      }
    } catch (error) {
      console.error("Error saving profile:", error);
      toast.error(t("profilePage.saveError"));
    } finally {
      setSaving(false)
    }
  }

  const handleCancel = () => {
    setIsEditing(false)
    if (user) setUserInfo(user)
    setAvatarFile(null)
    if (userInfo.avatar) {
        const url = userInfo.avatar.startsWith('http') ? userInfo.avatar : `${baseUrl}${userInfo.avatar}`;
        setAvatarPreview(url);
    } else {
        setAvatarPreview(null);
    }
  }

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isEditing && !saving) void handleSave()
  }

  const setField = (field: TextField | "biography", value: string) =>
    setUserInfo((prev: User) => ({ ...prev, [field]: value }))

  const roleLabel = ROLE_KEYS[userInfo.role] ? t(`adminUsers.roles.${ROLE_KEYS[userInfo.role]}`) : userInfo.role
  const fullName = `${userInfo.first_name ?? ""} ${userInfo.last_name ?? ""}`.trim()

  const fields: { id: string; field: TextField; label: string; type?: string; autoComplete: string }[] = [
    { id: "first-name", field: "first_name", label: t("profilePage.fields.firstName"), autoComplete: "given-name" },
    { id: "last-name", field: "last_name", label: t("profilePage.fields.lastName"), autoComplete: "family-name" },
    { id: "email", field: "email", label: t("profilePage.fields.email"), type: "email", autoComplete: "email" },
    { id: "departement", field: "department", label: t("profilePage.fields.department"), autoComplete: "organization-title" },
    { id: "phone", field: "phone", label: t("profilePage.fields.phone"), type: "tel", autoComplete: "tel" },
    { id: "location", field: "location", label: t("profilePage.fields.location"), autoComplete: "address-level2" },
  ]

  return (
    <form className="ops-page space-y-6" onSubmit={onSubmit} aria-busy={saving}>
      <OperationsHeading
        title={t("profilePage.title")}
        description={t("profilePage.description")}
        actions={!isEditing ? (
          <Button type="button" onClick={() => setIsEditing(true)}>
            <Pencil aria-hidden="true" />{t("profilePage.edit")}
          </Button>
        ) : (
          <>
            <Button type="button" variant="outlined" onClick={handleCancel} disabled={saving}>
              <X aria-hidden="true" />{t("profilePage.cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              <Save aria-hidden="true" />{t("profilePage.save")}
            </Button>
          </>
        )}
      />

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <section aria-label={t("profilePage.contact")} className="ops-surface p-6">
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="relative">
              <Avatar className="h-28 w-28">
                <AvatarImage src={avatarUrl} alt={t("profilePage.avatarAlt")} />
                <AvatarFallback className="bg-(--md-primary-container) text-2xl text-(--md-on-primary-container)">
                  {userInfo.first_name?.[0]}{userInfo.last_name?.[0]}
                </AvatarFallback>
              </Avatar>
              {isEditing && (
                <Button
                  type="button"
                  size="icon"
                  variant="filled"
                  className="absolute right-0 bottom-0 rounded-full"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label={t("profilePage.changeAvatar")}
                  title={t("profilePage.changeAvatar")}
                >
                  <Camera aria-hidden="true" />
                </Button>
              )}
              <input
                type="file"
                ref={fileInputRef}
                className="hidden"
                accept="image/*"
                tabIndex={-1}
                aria-hidden="true"
                onChange={handleAvatarChange}
              />
            </div>

            <div className="space-y-2">
              <h2 className="ops-section-title">{fullName}</h2>
              {userInfo.role && <span className="ops-pill" data-tone="neutral">{roleLabel}</span>}
              {userInfo.department && <p className="text-sm text-muted-foreground">{userInfo.department}</p>}
            </div>

            <ul className="w-full space-y-2 border-t border-border pt-4 text-left text-sm">
              <li className="flex items-center gap-2">
                <Mail className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 break-all">{userInfo.email}</span>
              </li>
              {userInfo.phone && (
                <li className="flex items-center gap-2">
                  <Phone className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span>{userInfo.phone}</span>
                </li>
              )}
              {userInfo.location && (
                <li className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span>{userInfo.location}</span>
                </li>
              )}
              <li className="flex items-center gap-2">
                <Calendar className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span>{userInfo.date_joined ? t("profilePage.joined", { date: formatDate(userInfo.date_joined) }) : t("profilePage.joinedUnknown")}</span>
              </li>
            </ul>
          </div>
        </section>

        <section aria-labelledby="profile-personal" className="ops-surface space-y-6 p-6 lg:col-span-2">
          <div>
            <h2 id="profile-personal" className="ops-section-title">{t("profilePage.personal.title")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("profilePage.personal.description")}</p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {fields.map(({ id, field, label, type, autoComplete }) => (
              <div key={id} className="space-y-2">
                <Label htmlFor={id}>{label}</Label>
                <Input
                  id={id}
                  type={type ?? "text"}
                  autoComplete={autoComplete}
                  value={userInfo[field] || ''}
                  onChange={(e) => setField(field, e.target.value)}
                  disabled={!isEditing}
                />
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <Label htmlFor="bio">{t("profilePage.fields.bio")}</Label>
            <Textarea
              id="bio"
              rows={4}
              value={userInfo.biography || ''}
              onChange={(e) => setField("biography", e.target.value)}
              disabled={!isEditing}
              placeholder={t("profilePage.fields.bioPlaceholder")}
            />
          </div>
        </section>
      </div>
    </form>
  )
}
