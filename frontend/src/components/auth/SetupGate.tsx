import { Navigate, useLocation } from "react-router"
import { useAuthStore } from "@/lib/store/auth"
import { useSetupStatus } from "@/lib/hooks/useSetup"

/** Where to go after finishing setup: a same-site path from ?next=, else /assistants. */
function nextPath(search: string): string {
  const next = new URLSearchParams(search).get("next")
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/assistants"
}

/**
 * Sends people to /setup until onboarding is finished (spec §7.5).
 *
 * AuthProvider holds the routes back until both the session refresh and the
 * status request have settled (or 8 s passed), so this never decides on
 * partial information. Without a status — the request failed or is late —
 * the routes behave as before; a late answer re-renders and re-evaluates.
 */
export function SetupGate({ children }: { children: React.ReactNode }) {
  const { pathname, search, key } = useLocation()
  // <Navigate> navigates from an effect, once per mount. When a page navigates
  // on its own right after the gate redirected (the login form does), the
  // gate renders the same <Navigate> again and its effect would not re-run,
  // leaving a blank page. Keying it by location remounts it every time.
  const redirect = (to: string) => <Navigate key={key} to={to} replace />
  const user = useAuthStore((s) => s.user)
  const { data: status } = useSetupStatus()

  if (!status) return <>{children}</>
  const onSetup = pathname === "/setup"

  // 1–2. No account yet: everything leads to /setup.
  if (status.needs_admin) {
    return onSetup ? <>{children}</> : redirect("/setup")
  }

  // 3. /setup once an account exists. The gate is the only thing that leaves
  // /setup, so a status change and a page's own navigation never race.
  if (onSetup) {
    if (!user) return redirect("/login")
    if (!user.is_admin) return redirect("/assistants")
    if (status.onboarding_status === "skipped") return redirect("/admin")
    if (status.onboarding_status === "done") return redirect(nextPath(search))
    return <>{children}</>
  }

  // 4. An admin mid-setup is sent back to the saved step. 5. Regular users never are.
  if (user?.is_admin && status.onboarding_status === "in_progress") {
    return redirect("/setup")
  }
  return <>{children}</>
}
