import axios, { AxiosError } from 'axios';
import { toast } from 'sonner';
import i18next from 'i18next';
import { reportNetworkFailure, reportServerReachable } from './connectivity';

export function normalizeApiUrl(value: string): string {
  const base = value.replace(/\/+$/, '');
  return base.endsWith('/api') ? base : `${base}/api`;
}
export const API_BASE_URL = normalizeApiUrl(import.meta.env.VITE_API_URL || 'http://localhost:8000');
export const API_ORIGIN = API_BASE_URL.replace(/\/api$/, '');
export const getAuthToken = (): string | null => null;
export const getAuthHeaders = () => ({ 'Content-Type': 'application/json' });
let csrfPromise: Promise<string> | undefined;
let sessionVersion = 0;
const expiredListeners = new Set<() => void>();
const requestVersions = new WeakMap<object, number>();
export function advanceSession(): void { sessionVersion += 1; resetCsrf(); }
export function onSessionExpired(listener: () => void): () => void {
  expiredListeners.add(listener);
  return () => { expiredListeners.delete(listener); };
}
function checkSession(status: number | undefined, url: string, version: number): void {
  // A forbidden operation (403), including a CSRF failure, is not an expired session.
  if (status !== 401 || version !== sessionVersion || /\/accounts\/(login|register|csrf|check-availability|admin-portal\/(login|register))\//.test(url)) return;
  advanceSession();
  expiredListeners.forEach(listener => listener());
}
export function resetCsrf(): void { csrfPromise = undefined; }
export async function ensureCsrf(): Promise<string> {
  if (!csrfPromise) {
    const pending = fetch(`${API_BASE_URL}/accounts/csrf/`, { credentials: 'include' })
      .then(async response => {
        if (!response.ok) throw new Error(i18next.t('errors.sessionPrepare'));
        const body = await response.json();
        const token = body.data?.csrfToken ?? body.csrfToken;
        if (typeof token !== 'string' || !token) throw new Error(i18next.t('errors.sessionInvalid'));
        return token;
      }).catch(error => { if (csrfPromise === pending) csrfPromise = undefined; throw error; });
    csrfPromise = pending;
  }
  return csrfPromise;
}

// Axios consumers always receive an AxiosResponse. Only its data is unwrapped.
export const api = axios.create({ baseURL: API_BASE_URL, timeout: 45000, withCredentials: true });
api.interceptors.request.use(async config => {
  requestVersions.set(config, sessionVersion);
  if (/^Bearer (null|undefined)?$/i.test(String(config.headers.get('Authorization') || ''))) config.headers.delete('Authorization');
  if (!['get', 'head', 'options'].includes(config.method || 'get')) {
    config.headers.set('X-CSRFToken', await ensureCsrf());
  }
  if (config.data instanceof FormData) config.headers.delete('Content-Type');
  return config;
});
api.interceptors.response.use(response => {
  reportServerReachable();
  const body = response.data;
  if (body && typeof body === 'object' && body.success === false) throw new Error(body.message || body.error || i18next.t('errors.refused'));
  if (body && typeof body === 'object' && 'success' in body && 'data' in body) response.data = body.data;
  return response;
}, (error: AxiosError<{ message?: string; detail?: string; error?: string }>) => {
  checkSession(error.response?.status, error.config?.url || '', error.config ? (requestVersions.get(error.config) ?? sessionVersion) : sessionVersion);
  if (error.response) reportServerReachable();
  else if (error.code !== 'ERR_CANCELED') reportNetworkFailure();
  const body = error.response?.data;
  if (error.response?.status && error.response.status >= 500) {
    toast.error(body?.message || body?.error || i18next.t('errors.unavailable'));
  }
  return Promise.reject(error);
});

// Explicit compatibility interface for pages still consuming a native Response.
// The authentication, CSRF policy and base URL live here, never in a window.fetch shim.
export async function apiFetch(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const version = sessionVersion;
  let url = input instanceof Request ? input.url : String(input);
  url = url.replace(/^http:\/\/(localhost|127\.0\.0\.1):8000(?=\/)/, API_ORIGIN);
  if (!/^https?:/.test(url)) url = `${API_BASE_URL}/${url.replace(/^\/+/, '')}`;
  const target = new URL(url);
  if (target.origin !== new URL(API_BASE_URL).origin) throw new Error(i18next.t('errors.apiOrigin'));
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  if (/^Bearer (null|undefined)?$/i.test(headers.get('Authorization') || '')) headers.delete('Authorization');
  const method = (init.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) headers.set('X-CSRFToken', await ensureCsrf());
  let response: Response;
  try {
    response = await fetch(input instanceof Request ? new Request(url, input) : url, { ...init, headers, credentials: 'include' });
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) reportNetworkFailure();
    throw error;
  }
  reportServerReachable();
  checkSession(response.status, url, version);
  return response;
}
export default api;
