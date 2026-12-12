import api from '@/lib/api-client';
import i18next from 'i18next';

export type ChatKind = 'facts' | 'guidance' | 'clarification';
export type ChatCell = string | number | boolean | null;

/** Question proposée : `label` s'affiche sur le bouton, `message` est envoyé au chat. */
export interface ChatOption {
  label: string;
  message: string;
}

/** Réponse structurée du moteur local. Les champs ajoutés par le serveur sont normalisés ici. */
export interface ChatReply {
  /** Texte complet du serveur (repli lisible partout). */
  text: string;
  kind: ChatKind;
  source: string | null;
  asOf: string | null;
  suggestions: ChatOption[];
  choices: ChatOption[];
  columns: string[];
  columnKeys: string[];
  rows: ChatCell[][];
  truncated: boolean;
  emptyReason: 'no_match' | 'no_data' | null;
  link: string | null;
}

export interface ChatResponse {
  success: boolean;
  /** Texte à afficher tel quel (réponse sans structure, ou repli). */
  data: string;
  reply?: ChatReply;
  message?: string;
  error?: string;
}

type Dict = Record<string, unknown>;

const isDict = (value: unknown): value is Dict => typeof value === 'object' && value !== null && !Array.isArray(value);

const asStrings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

const asOptions = (value: unknown): ChatOption[] =>
  Array.isArray(value)
    ? value.flatMap(item =>
        isDict(item) && typeof item.label === 'string' && typeof item.message === 'string'
          ? [{ label: item.label, message: item.message }]
          : [])
    : [];

const asCell = (value: unknown): ChatCell =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : null;

const asRows = (value: unknown): ChatCell[][] =>
  Array.isArray(value) ? value.filter(Array.isArray).map(row => row.map(asCell)) : [];

/** Les liens du serveur ne sont suivis que s'ils restent dans l'application. */
const asInternalLink = (value: unknown): string | null =>
  typeof value === 'string' && /^\/(?!\/)/.test(value) ? value : null;

const isKind = (value: unknown): value is ChatKind =>
  value === 'facts' || value === 'guidance' || value === 'clarification';

/** Transforme `data` en réponse structurée ; `null` si la réponse n'a pas de texte. */
export function parseChatReply(payload: unknown): ChatReply | null {
  if (!isDict(payload) || typeof payload.user_friendly_response !== 'string') return null;
  const columns = asStrings(payload.columns);
  const columnKeys = asStrings(payload.column_keys);
  return {
    text: payload.user_friendly_response,
    kind: isKind(payload.kind) ? payload.kind : 'facts',
    source: typeof payload.source === 'string' && payload.source ? payload.source : null,
    asOf: typeof payload.as_of === 'string' ? payload.as_of : null,
    suggestions: asOptions(payload.suggestions),
    choices: asOptions(payload.choices),
    columns,
    // Sans clés exploitables, les valeurs restent affichées telles quelles.
    columnKeys: columnKeys.length === columns.length ? columnKeys : columns.map(() => ''),
    rows: asRows(payload.rows),
    truncated: payload.truncated === true,
    emptyReason: payload.empty_reason === 'no_match' || payload.empty_reason === 'no_data' ? payload.empty_reason : null,
    link: asInternalLink(payload.link),
  };
}

/** Date de lecture des données, à la minute : les secondes n'apprennent rien. */
export function formatReadAt(asOf: string | null, language: string): string {
  const date = asOf ? new Date(asOf) : null;
  return date && Number.isFinite(date.getTime())
    ? date.toLocaleString(language === 'en' ? 'en-US' : 'fr-FR', { dateStyle: 'short', timeStyle: 'short' })
    : '';
}

const sourceLine = (reply: ChatReply): string => {
  if (!reply.source) return '';
  const date = formatReadAt(reply.asOf, i18next.resolvedLanguage ?? 'fr');
  return `\n\n${i18next.t('chat.source', { source: reply.source, date })}`;
};

export const sendChatMessage = async (message: string, history: { role: 'user' | 'assistant'; content: string }[] = []): Promise<ChatResponse> => {
  try {
    const response = await api.post('/forecasting/chat/', {
      message,
      history: history.slice(-10),
      language: i18next.resolvedLanguage === 'en' ? 'en' : 'fr',
    });
    const raw = response.data;

    // L'endpoint retourne { success, data, message } ; data contient la réponse structurée.
    const payload = raw?.data ?? raw;
    const reply = parseChatReply(payload);

    let displayContent = '';
    if (reply) {
      displayContent = reply.text + sourceLine(reply);
    } else if (typeof payload === 'object' && payload !== null) {
      displayContent = JSON.stringify(payload, null, 2);
    } else {
      displayContent = String(payload ?? '');
    }

    return {
      success: true,
      data: displayContent,
      reply: reply ?? undefined,
      message: raw?.message,
    };
  } catch (error: unknown) {
    const axiosError = error as { response?: { data?: { message?: string; error?: string } }; message?: string };
    const msg =
      axiosError?.response?.data?.message ||
      axiosError?.response?.data?.error ||
      axiosError?.message ||
      i18next.t('errors.chatFailed');
    return { success: false, error: msg, data: '' };
  }
};
