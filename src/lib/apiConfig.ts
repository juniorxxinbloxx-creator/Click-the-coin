/**
 * Runtime API & subdirectory hosting helpers for both same-origin deployments
 * and embedded HTML5 builds (such as itch.io subdirectory hosting).
 */

function normalizeHttpsBaseUrl(raw: string | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const isLocalHost =
      parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (parsed.protocol !== 'https:' && !isLocalHost) {
      return '';
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

const CONFIGURED_API_BASE_URL = normalizeHttpsBaseUrl(
  typeof import.meta !== 'undefined' && import.meta.env
    ? (import.meta.env.VITE_API_BASE_URL as string | undefined)
    : undefined
);

const IS_ITCH_BUILD =
  typeof import.meta !== 'undefined' &&
  Boolean(import.meta.env) &&
  import.meta.env.VITE_ITCH_BUILD === 'true';

/**
 * Returns true when running inside an HTML5 subdirectory / iframe host such as itch.io,
 * where root-relative history rewrites (e.g. `replaceState('/login')`) would break
 * relative asset resolution.
 */
export function isHostedInSubdirectory(): boolean {
  if (IS_ITCH_BUILD) return true;
  if (typeof window === 'undefined') return false;
  try {
    const host = window.location.hostname.toLowerCase();
    if (
      host === 'itch.io' ||
      host.endsWith('.itch.io') ||
      host.endsWith('.itch.zone') ||
      host.endsWith('.hwcdn.net')
    ) {
      return true;
    }
    const pathname = window.location.pathname;
    if (pathname.endsWith('.html') || pathname.startsWith('/html/')) {
      return true;
    }
    if (window.location.protocol === 'file:') {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Resolves a backend API path (starting with `/api/...`) to either a relative same-origin
 * URL (default deployment) or the configured HTTPS backend origin (itch.io / external HTML5 host).
 */
export function resolveApiUrl(apiPath: string): string {
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  if (CONFIGURED_API_BASE_URL) {
    return `${CONFIGURED_API_BASE_URL}${normalizedPath}`;
  }
  return normalizedPath;
}
