const STORAGE_KEY = 'socialpost_api_base_url';

export function isCapacitorNativeOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  const proto = window.location.protocol;
  if (proto === 'capacitor:' || proto === 'ionic:') return true;
  if (host === 'localhost' && !window.location.port) return true;
  return false;
}

export function getApiBaseUrl(): string {
  const envUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
  if (envUrl) return envUrl.replace(/\/+$/, '');
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY)?.trim();
      if (saved) return saved.replace(/\/+$/, '');
    } catch {
      // Storage unavailable
    }
  }
  return '';
}

export function setApiBaseUrl(rawUrl: string): { ok: boolean; error?: string; normalized: string } {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    return { ok: true, normalized: '' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') {
      return { ok: false, error: 'Server URL must start with https://', normalized: '' };
    }
    const clean = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
    window.localStorage.setItem(STORAGE_KEY, clean);
    return { ok: true, normalized: clean };
  } catch {
    return { ok: false, error: 'Enter a valid URL (for example: https://your-server.com)', normalized: '' };
  }
}

export function isStandaloneWithoutBackend(): boolean {
  return isCapacitorNativeOrigin() && !getApiBaseUrl();
}

export function apiUrl(path: string): string {
  const base = getApiBaseUrl();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return base ? `${base}${normalizedPath}` : normalizedPath;
}
