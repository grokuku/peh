import { HolafFetch, HolafFetchError } from '@holaf/holaf-fetch.js';

/**
 * Couche HTTP de PEH — adossée à la brique holaf `fetch`
 * (vendor/holaf/holaf-fetch.js) : JSON blindé, erreurs typées, timeout.
 *
 * Défauts globaux : timeout 30 s (défaut de la brique). Aucun retry global
 * pour ne pas rejouer une mutation (POST/DELETE) ; les appels en lecture qui
 * le souhaitent le passent explicitement.
 */
HolafFetch.configure({ timeout: 30000 });

export { HolafFetch, HolafFetchError };

/** Extrait un message lisible d'une erreur (HolafFetchError ou Error). */
export function getErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object') {
    const e = err as { data?: { error?: unknown; detail?: unknown }; message?: unknown };
    if (e.data && typeof e.data.error === 'string' && e.data.error) return e.data.error;
    if (e.data && typeof e.data.detail === 'string' && e.data.detail) return e.data.detail;
    if (typeof e.message === 'string' && e.message) return e.message;
  }
  return fallback;
}

export const api = {
  get: <T = unknown>(url: string, opts?: Record<string, unknown>) => HolafFetch.get<T>(url, opts),
  post: <T = unknown>(url: string, opts?: Record<string, unknown>) => HolafFetch.post<T>(url, opts),
  put: <T = unknown>(url: string, opts?: Record<string, unknown>) => HolafFetch.put<T>(url, opts),
  patch: <T = unknown>(url: string, opts?: Record<string, unknown>) => HolafFetch.patch<T>(url, opts),
  delete: <T = unknown>(url: string, opts?: Record<string, unknown>) => HolafFetch.delete<T>(url, opts),
};
