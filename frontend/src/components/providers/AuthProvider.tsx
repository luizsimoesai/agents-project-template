import { useEffect, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { useAuthStore } from "@/lib/store/auth"
import { refreshSession } from "@/lib/api/auth"
import { fetchSetupStatus } from "@/lib/api/setup"
import { SETUP_STATUS_KEY } from "@/lib/hooks/useSetup"
import Loading from "@/routes/Loading"

// How long the routes wait for the initial refresh and the setup status. The
// refresh fetch is never aborted: if the server already rotated the token,
// losing its response would make the next refresh look like a replay and end
// the session.
export const REFRESH_WAIT_MS = 8000

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient()
  const [ready, setReady] = useState(() => !!useAuthStore.getState().accessToken)

  useEffect(() => {
    // On page reload Zustand state is empty. The refresh token lives in an
    // HttpOnly cookie we can't read from JS, so we just try /auth/refresh and
    // hold the routes back until we know whether a session exists. The setup
    // status loads in parallel so SetupGate never routes on half the facts.
    if (useAuthStore.getState().accessToken) return
    const timer = setTimeout(() => setReady(true), REFRESH_WAIT_MS)
    const status = queryClient
      .fetchQuery({ queryKey: SETUP_STATUS_KEY, queryFn: fetchSetupStatus, retry: false })
      .catch(() => undefined)
    const session = refreshSession().catch(() => {
      // A late failure must not end a login made while the routes were open.
      if (!useAuthStore.getState().accessToken) useAuthStore.getState().clearAuth()
    })
    Promise.all([status, session]).finally(() => {
      clearTimeout(timer)
      setReady(true)
    })
    return () => clearTimeout(timer)
  }, [queryClient])

  if (!ready) return <Loading />

  return <>{children}</>
}
