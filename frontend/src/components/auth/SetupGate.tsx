import { Navigate, useLocation } from "react-router"
import { useAuthStore } from "@/lib/store/auth"
import { useSetupStatus } from "@/lib/hooks/useSetup"

/**
 * Sends people to /setup until onboarding is finished (spec §7.5).
 *
 * AuthProvider holds the routes back until both the session refresh and the
 * status request have settled (or 8 s passed), so this never decides on
 * partial information. Without a status — the request failed or is late —
 * the routes behave as before; a late answer re-renders and re-evaluates.
 */
export function SetupGate({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation()
  const user = useAuthStore((s) => s.user)
  const { data: status } = useSetupStatus()

  if (!status) return <>{children}</>
  const onSetup = pathname === "/setup"

  // 1–2. No account yet: everything leads to /setup.
  if (status.needs_admin) {
    return onSetup ? <>{children}</> : <Navigate to="/setup" replace />
  }

  // 3. /setup once an account exists.
  if (onSetup) {
    if (!user) return <Navigate to="/login" replace />
    const open = status.onboarding_status === "pending" || status.onboarding_status === "in_progress"
    if (!user.is_admin || !open) return <Navigate to="/assistants" replace />
    return <>{children}</>
  }

  // 4. An admin mid-setup is sent back to the saved step. 5. Regular users never are.
  if (user?.is_admin && status.onboarding_status === "in_progress") {
    return <Navigate to="/setup" replace />
  }
  return <>{children}</>
}
