const TOKEN_KEY = 'JWT-Token';
const EXPIRED_MSG_KEY = 'MedCare-Session-Notice';

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearStoredToken(reason?: string): void {
  localStorage.removeItem(TOKEN_KEY);
  if (reason) {
    sessionStorage.setItem(EXPIRED_MSG_KEY, reason);
  }
}

export function consumeSessionNotice(): string | null {
  const msg = sessionStorage.getItem(EXPIRED_MSG_KEY);
  if (msg) sessionStorage.removeItem(EXPIRED_MSG_KEY);
  return msg;
}

let unauthorizedHandler: ((reason: string) => void) | null = null;

export function registerUnauthorizedHandler(fn: (reason: string) => void): void {
  unauthorizedHandler = fn;
}

function parseFastApiError(data: unknown, fallback: string): string {
  if (!data || typeof data !== 'object') return fallback;
  const obj = data as Record<string, unknown>;
  if (typeof obj.detail === 'string') return obj.detail;
  if (Array.isArray(obj.detail)) {
    return obj.detail
      .map((e) => {
        if (typeof e === 'string') return e;
        if (e && typeof e === 'object' && 'msg' in e) {
          return String((e as { msg: unknown }).msg);
        }
        return JSON.stringify(e);
      })
      .join(' • ');
  }
  return fallback;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  skipAuthRedirect = false
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (
    options.body &&
    typeof options.body === 'string' &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, { ...options, headers });

  if (!response.ok) {
    let errBody: unknown = null;
    try {
      errBody = await response.json();
    } catch {
      // ignore JSON parse errors
    }
    const detail = parseFastApiError(
      errBody,
      `Request failed with status ${response.status}`
    );

    if (response.status === 401 && !skipAuthRedirect) {
      clearStoredToken(detail || 'Session expired. Please sign in again.');
      if (unauthorizedHandler) {
        unauthorizedHandler(detail || 'Session expired. Please sign in again.');
      }
    }

    throw new ApiError(response.status, detail);
  }

  return (await response.json()) as T;
}

export function buildWsUrl(path: string): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}${path}`;
}
