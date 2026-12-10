import api, { API_BASE_URL } from './api-client';

interface Page<T> { results: T[]; next?: string | null; count?: number }

/** Django serializes decimal quantities as strings; do not silently turn invalid values into zero. */
export function normalizeProduct<T extends { current_stock: number; stock_threshold: number }>(product: T): T {
  const quantity = (value: unknown): number => {
    if ((typeof value !== 'number' && typeof value !== 'string') || (typeof value === 'string' && !value.trim())) {
      throw new Error('Quantité de stock invalide.');
    }
    const result = Number(value);
    if (!Number.isFinite(result)) throw new Error('Quantité de stock invalide.');
    return result;
  };
  return { ...product, current_stock: quantity(product.current_stock), stock_threshold: quantity(product.stock_threshold) };
}

/** Read every page sequentially; never return a partial list as a complete result. */
export async function fetchAllPages<T>(path: string, signal?: AbortSignal): Promise<T[]> {
  const base = new URL(`${API_BASE_URL}/`);
  let next: string | null = new URL(path, base).href;
  const seen = new Set<string>();
  const items: T[] = [];
  for (let page = 0; next; page++) {
    signal?.throwIfAborted();
    const url: URL = new URL(next);
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname) || url.username || url.password) {
      throw new Error('Lien de pagination API non autorisé.');
    }
    if (seen.has(url.href) || page >= 1000) throw new Error('Pagination interrompue : trop de pages ou lien répété.');
    seen.add(url.href);
    const response: { data: Page<T> | T[] } = await api.get<Page<T> | T[]>(url.href, { signal });
    const data: Page<T> | T[] = response.data;
    if (Array.isArray(data)) {
      if (page > 0) throw new Error('Format de pagination incohérent.');
      return data;
    }
    if (!data || !Array.isArray(data.results) || (data.next != null && typeof data.next !== 'string')) {
      throw new Error('Réponse paginée invalide.');
    }
    items.push(...data.results);
    next = data.next ? new URL(data.next, url).href : null;
    if (!next && typeof data.count === 'number' && items.length < data.count) {
      throw new Error('Catalogue incomplet. Veuillez actualiser les données.');
    }
  }
  return items;
}
