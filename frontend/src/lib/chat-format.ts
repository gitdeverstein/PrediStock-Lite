import { formatDateWith, formatNumber } from '@/components/achat-vente/format';
import type { ChatCell } from '@/services/chatbotService';

/** Nombre de lignes montrées avant « Voir plus ». */
export const CHAT_VISIBLE_ROWS = 5;

const MONEY_KEYS = new Set(['price', 'value', 'amount', 'line_amount', 'previous_amount', 'change']);
const NUMBER_KEYS = new Set([
  'stock', 'threshold', 'gap', 'count', 'product_count', 'total_stock', 'lead_time', 'products_supplied',
  'forecast_stock', 'quantity_sold', 'suggested_qty', 'quantity', 'sales_count', 'orders', 'measured_delay',
  'lowest_forecast',
]);
const DATE_KEYS = new Set(['date', 'rupture_date', 'threshold_date', 'last_movement', 'created']);
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Colonne chiffrée : alignée à droite dans le tableau. */
export const isNumericColumn = (key: string): boolean => MONEY_KEYS.has(key) || NUMBER_KEYS.has(key);

/** Valeur d'une case, formatée selon la langue active ; « — » si vide. */
export function formatChatCell(key: string, value: ChatCell): string {
  if (value === null || value === '') return '—';
  if (typeof value === 'boolean') return String(value);
  if (isNumericColumn(key) && Number.isFinite(Number(value))) {
    return formatNumber(value, { maximumFractionDigits: MONEY_KEYS.has(key) ? 0 : 2 });
  }
  if (DATE_KEYS.has(key) && typeof value === 'string') {
    const dayOnly = DATE_ONLY.exec(value);
    // Une date sans heure est lue comme jour local : `new Date('2026-12-01')` la décalerait en UTC.
    const date = dayOnly ? new Date(Number(dayOnly[1]), Number(dayOnly[2]) - 1, Number(dayOnly[3])) : value;
    return formatDateWith(date, { day: '2-digit', month: 'short', year: 'numeric' });
  }
  return String(value);
}

/**
 * Sépare l'en-tête d'une réponse des lignes que le serveur répète en puces (« • … »).
 * Le tableau et les boutons remplacent ces puces ; s'il n'y en a pas, l'en-tête est la réponse entière.
 */
export function splitReplyText(text: string): { head: string; hadBullets: boolean } {
  const lines = text.split('\n');
  const first = lines.findIndex(line => line.startsWith('• '));
  if (first === -1) return { head: text.trim(), hadBullets: false };
  return { head: lines.slice(0, first).join('\n').trim(), hadBullets: true };
}
