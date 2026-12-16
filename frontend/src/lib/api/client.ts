import { useAuthStore } from "@/lib/store/auth"

/**
 * An absolute URL stays as is; "" or a path ("/langgraph") is resolved against
 * the page's origin, for deployments that serve the API behind the same host.
 * A trailing "/" is dropped so callers can append "/path".
 */
export function resolveBase(url: string): string {
  const absolute = /^https?:\/\//i.test(url) ? url : `${window.location.origin}${url}`
  return absolute.replace(/\/+$/, "")
}

/** Custom REST routes (/api/v1/*). */
export const API_URL = resolveBase(import.meta.env.VITE_API_URL ?? "http://localhost:2026")
/** Aegra's LangGraph API (/threads, /runs, /assistants). Same server by default. */
export const LANGGRAPH_URL = import.meta.env.VITE_LANGGRAPH_URL
  ? resolveBase(import.meta.env.VITE_LANGGRAPH_URL)
  : API_URL

export type ApiBase = "api" | "langgraph"

let refreshPromise: Promise<boolean> | null = null

async function doRefresh(): Promise<boolean> {
  // The refresh token lives in an HttpOnly cookie the browser sends
  // automatically on credentials:"include". JS never sees it.
  try {
    const res = await fetch(`${API_URL}/api/v1/auth/refresh`, {
      method: "POST",
      credentials: "include",
    })
    if (!res.ok) {
      // Server rejected the refresh token — the cookie was cleared by the
      // server response if applicable, nothing for us to clean up locally.
      return false
    }
    const data = await res.json()
    const meRes = await fetch(`${API_URL}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${data.access_token}` },
    })
    if (!meRes.ok) {
      // /auth/me failed (deactivated user, etc.) — log out cleanly.
      useAuthStore.getState().clearAuth()
      return false
    }
    const user = await meRes.json()
    useAuthStore.getState().setAuth(data.access_token, user)
    return true
  } catch {
    return false
  }
}

export async function tryRefresh(): Promise<boolean> {
  // Single-flight: concurrent 401s share one in-flight refresh. A 401 that
  // arrives AFTER the refresh has resolved doesn't need to refresh again —
  // apiClient's "tokenAtStart vs current" check below catches that case and
  // simply retries with the rotated token. So we can null this out the
  // moment the work settles.
  if (refreshPromise) return refreshPromise

  refreshPromise = doRefresh().finally(() => {
    refreshPromise = null
  })
  return refreshPromise
}

/**
 * `fetch` with the session: sends the access token and, on a 401, refreshes it
 * once and repeats the request. Both `apiClient` and the LangGraph SDK use it,
 * so there is one place that decides what an expired session does.
 */
export async function authFetch(url: string | URL, options: RequestInit = {}): Promise<Response> {
  const tokenAtStart = useAuthStore.getState().accessToken
  const { authorization: _ignored, ...headers } = Object.fromEntries(new Headers(options.headers))

  // credentials:"include" is required for cross-origin requests so the
  // browser sends the HttpOnly refresh cookie to /auth/refresh and /auth/logout.
  const send = (token: string | null) =>
    fetch(url, {
      ...options,
      headers: token ? { ...headers, Authorization: `Bearer ${token}` } : headers,
      credentials: "include",
    })

  const res = await send(tokenAtStart)
  if (res.status !== 401) return res

  // If the token in the store has changed since we issued the request, a
  // concurrent refresh already rotated it — just retry with the new token
  // and skip triggering another refresh.
  const currentToken = useAuthStore.getState().accessToken
  if (currentToken && currentToken !== tokenAtStart) return send(currentToken)

  if (await tryRefresh()) return send(useAuthStore.getState().accessToken)

  // Refresh failed — clear auth and redirect. Throw so callers don't try to
  // parse a 401 response body while navigation is in progress.
  useAuthStore.getState().clearAuth()
  if (typeof window !== "undefined") {
    window.location.href = "/login"
  }
  throw new ApiAuthError()
}

export async function apiClient(
  path: string,
  { base = "api", headers, ...options }: RequestInit & { base?: ApiBase } = {}
): Promise<Response> {
  return authFetch(`${base === "langgraph" ? LANGGRAPH_URL : API_URL}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(headers as Record<string, string>) },
  })
}

export class ApiAuthError extends Error {
  constructor() {
    super("Authentication required")
    this.name = "ApiAuthError"
  }
}
