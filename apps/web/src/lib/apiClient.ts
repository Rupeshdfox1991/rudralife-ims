// ============================================================================
// Tiny typed wrapper around fetch — every call sends cookies (so the API's
// httpOnly access/refresh cookies travel automatically) and throws an
// ApiError with a server-supplied message when the response isn't 2xx.
//
// Why not a heavy client (Axios, Tanstack Query)? Two reasons:
//   1. Keep the bundle tight — the existing local-first code already runs a
//      synchronous in-memory store, so the API surface is small.
//   2. Make the migration mechanical — repo actions become async functions
//      that call api.get/post; everything else (selectors, components)
//      stays put.
//
// Access-token expiry: the access cookie is short-lived (~15 min). On any
// 401 from a non-auth endpoint we transparently call /api/auth/refresh once
// and retry the original request. If refresh also 401s, we dispatch an
// `auth:expired` window event so AuthContext can clear the user.
// ============================================================================

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message)
    this.name = 'ApiError'
  }
}

interface ApiOptions {
  query?: Record<string, string | number | boolean | undefined>
}

const AUTH_EXEMPT_PATHS = ['/api/auth/login', '/api/auth/logout', '/api/auth/refresh']

// A single in-flight refresh shared across concurrent 401s. Without this,
// every parallel request would fire its own /refresh and each new refresh
// would rotate the token under the previous one, racing them into failure.
let refreshInFlight: Promise<boolean> | null = null

async function tryRefresh(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight
  refreshInFlight = (async () => {
    try {
      const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
      return res.ok
    } catch {
      return false
    } finally {
      // Clear on next tick so a stampede of 401s in the same task all share
      // this resolution, but the next genuine expiry can refresh again.
      setTimeout(() => { refreshInFlight = null }, 0)
    }
  })()
  return refreshInFlight
}

async function rawFetch(url: string, method: string, body?: unknown): Promise<Response> {
  return fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'include',
  })
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  opts: ApiOptions = {},
): Promise<T> {
  const url = new URL(path.startsWith('/') ? path : `/${path}`, window.location.origin)
  if (opts.query) {
    Object.entries(opts.query).forEach(([k, v]) => {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v))
    })
  }
  const urlStr = url.toString()
  const normalisedPath = url.pathname

  let res = await rawFetch(urlStr, method, body)

  // Access token likely expired — try to refresh once and retry the original
  // request. Skip for the auth endpoints themselves (no recursion).
  if (res.status === 401 && !AUTH_EXEMPT_PATHS.includes(normalisedPath)) {
    const refreshed = await tryRefresh()
    if (refreshed) {
      res = await rawFetch(urlStr, method, body)
    } else {
      // Refresh cookie is also gone — tell the app to bounce to login.
      window.dispatchEvent(new CustomEvent('auth:expired'))
    }
  }

  const text = await res.text()
  // 204 / empty body / non-JSON → return {} as T
  let payload: unknown = undefined
  if (text) {
    try { payload = JSON.parse(text) } catch { payload = { raw: text } }
  }
  if (!res.ok) {
    const msg = (payload && typeof payload === 'object' && 'error' in payload && typeof (payload as { error: unknown }).error === 'string')
      ? (payload as { error: string }).error
      : `Request failed (${res.status})`
    throw new ApiError(res.status, msg)
  }
  return payload as T
}

export const api = {
  get: <T>(path: string, opts?: ApiOptions) => request<T>('GET', path, undefined, opts),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
}
