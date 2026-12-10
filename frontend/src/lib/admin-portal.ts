/**
 * Portail administrateur caché (`/4dm1n`) : logique pure, sans React ni réseau,
 * pour interpréter les réponses du backend (`/api/accounts/admin-portal/…`).
 */

export const ADMIN_PASSWORD_MIN_LENGTH = 12;

export type AdminPortalFormField =
  | "firstName"
  | "lastName"
  | "email"
  | "password"
  | "confirmPassword"
  | "setupKey";

/** Champs du backend (snake_case) → champs du formulaire. */
const SERVER_FIELD_MAP: Record<string, AdminPortalFormField> = {
  first_name: "firstName",
  last_name: "lastName",
  email: "email",
  password: "password",
  password_confirm: "confirmPassword",
  setup_key: "setupKey",
};

/** Ordre d'affichage : le focus va au premier champ en erreur dans cet ordre. */
export const ADMIN_PORTAL_FIELD_ORDER: AdminPortalFormField[] = [
  "firstName", "lastName", "email", "password", "confirmPassword", "setupKey",
];

export type AdminPortalFailure =
  | "invalidCredentials" // 401 : erreur générique, ne révèle rien sur le compte
  | "invalidKey"         // 403 : clé d'installation refusée
  | "locked"             // 409 : un administrateur actif existe déjà
  | "tooManyAttempts"    // 429
  | "disabled"           // 404 : portail coupé ou création désactivée
  | "validation"         // 400 : erreurs par champ
  | "unavailable";       // réseau, 5xx, CSRF, réponse illisible

export type AdminPortalFieldErrors = Partial<Record<AdminPortalFormField, string>>;

export type AdminPortalResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: AdminPortalFailure; fieldErrors: AdminPortalFieldErrors };

function firstMessage(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value;
  if (Array.isArray(value)) {
    const found = value.find(item => typeof item === "string" && item.trim());
    return typeof found === "string" ? found : null;
  }
  return null;
}

/** Erreurs de champ du backend (`data` d'une réponse 400) → erreurs du formulaire, une par champ. */
export function mapServerFieldErrors(data: unknown): AdminPortalFieldErrors {
  const errors: AdminPortalFieldErrors = {};
  if (!data || typeof data !== "object" || Array.isArray(data)) return errors;
  for (const [serverField, value] of Object.entries(data as Record<string, unknown>)) {
    const field = SERVER_FIELD_MAP[serverField];
    const message = firstMessage(value);
    if (field && message && !errors[field]) errors[field] = message;
  }
  return errors;
}

/** Premier champ en erreur selon l'ordre d'affichage (pour y placer le focus). */
export function firstErrorField(errors: AdminPortalFieldErrors): AdminPortalFormField | null {
  return ADMIN_PORTAL_FIELD_ORDER.find(field => Boolean(errors[field])) ?? null;
}

const FAILURE_BY_STATUS: Record<number, AdminPortalFailure> = {
  400: "validation",
  401: "invalidCredentials",
  403: "invalidKey",
  404: "disabled",
  409: "locked",
  429: "tooManyAttempts",
};

/** Réponse HTTP (statut + corps JSON déjà lu) → résultat typé. */
export function interpretAdminPortalResponse<T>(status: number, body: unknown): AdminPortalResult<T> {
  const envelope = body && typeof body === "object" ? (body as { data?: unknown }) : {};
  if (status >= 200 && status < 300) return { ok: true, data: envelope.data as T };
  const reason = FAILURE_BY_STATUS[status] ?? "unavailable";
  if (reason === "invalidKey") {
    // Un 403 sans erreur « setup_key » est un refus CSRF, pas une mauvaise clé.
    const fieldErrors = mapServerFieldErrors(envelope.data);
    return fieldErrors.setupKey
      ? { ok: false, reason, fieldErrors: { setupKey: fieldErrors.setupKey } }
      : { ok: false, reason: "unavailable", fieldErrors: {} };
  }
  return { ok: false, reason, fieldErrors: reason === "validation" ? mapServerFieldErrors(envelope.data) : {} };
}
