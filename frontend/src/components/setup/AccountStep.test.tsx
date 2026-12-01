import { afterEach, describe, expect, it, vi } from "vitest"
import { screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import SetupPage from "@/routes/SetupPage"
import { useAuthStore } from "@/lib/store/auth"
import { json, renderSetup, setupStatus } from "./test-utils"

const PENDING = setupStatus({ needs_admin: true, onboarding_status: "pending", onboarding_step: "account" })
const ADMIN = {
  id: "1",
  name: "Ada",
  email: "ada@example.com",
  is_admin: true,
  is_active: true,
  created_at: "2026-01-01T00:00:00Z",
}

afterEach(() => {
  vi.unstubAllGlobals()
  useAuthStore.setState({ accessToken: null, user: null })
})

async function fill(name: string, email: string, password: string, confirm: string) {
  await userEvent.type(screen.getByLabelText("Name"), name)
  await userEvent.type(screen.getByLabelText("Email"), email)
  await userEvent.type(screen.getByLabelText("Password"), password)
  await userEvent.type(screen.getByLabelText("Confirm password"), confirm)
  await userEvent.click(screen.getByRole("button", { name: "Create account" }))
}

describe("AccountStep", () => {
  it("says this is the administrator account", () => {
    renderSetup(<SetupPage />, PENDING)
    expect(screen.getByText("This will be the administrator account.")).toBeInTheDocument()
  })

  it("links short-password and mismatch errors to their fields", async () => {
    renderSetup(<SetupPage />, PENDING)
    await fill("Ada", "ada@example.com", "short", "different")
    const pw = screen.getByLabelText("Password")
    expect(await screen.findByText("Password must be at least 12 characters")).toHaveAttribute(
      "id",
      "password-error",
    )
    expect(pw).toHaveAttribute("aria-invalid", "true")
    expect(pw.getAttribute("aria-describedby")).toContain("password-error")
    expect(screen.getByText("Passwords do not match")).toHaveAttribute("id", "confirmPassword-error")
  })

  it("links name and email errors to their fields", async () => {
    renderSetup(<SetupPage />, PENDING)
    await userEvent.click(screen.getByRole("button", { name: "Create account" }))
    const email = screen.getByLabelText("Email")
    expect(await screen.findByText("Enter a valid email")).toHaveAttribute("id", "email-error")
    expect(email).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByLabelText("Name").getAttribute("aria-describedby")).toBe("name-error")
  })

  it("registers, signs in, and moves on to Providers", async () => {
    const calls: string[] = []
    let registered = false
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        calls.push(url.replace(/^https?:\/\/[^/]+/, ""))
        if (url.endsWith("/auth/register")) {
          registered = true
          return json(ADMIN, 201)
        }
        if (url.endsWith("/auth/login")) return json({ access_token: "tok", expires_in: 3600 })
        if (url.endsWith("/auth/me")) return json(ADMIN)
        if (url.endsWith("/setup/status")) {
          return json(registered ? setupStatus({ onboarding_step: "providers" }) : PENDING)
        }
        return json([])
      }),
    )
    renderSetup(<SetupPage />, PENDING)
    await fill("Ada", "ada@example.com", "correct-horse-battery", "correct-horse-battery")

    expect(await screen.findByRole("heading", { name: "Connect a model provider" })).toBeInTheDocument()
    const auth = calls.filter((c) => c.startsWith("/api/v1/auth/"))
    expect(auth.slice(0, 2)).toEqual(["/api/v1/auth/register", "/api/v1/auth/login"])
    expect(useAuthStore.getState().user?.is_admin).toBe(true)
  })

  it("shows the server's message when registration fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith("/setup/status")
          ? json(PENDING)
          : json({ detail: "A user with this email already exists" }, 409),
      ),
    )
    renderSetup(<SetupPage />, PENDING)
    await fill("Ada", "ada@example.com", "correct-horse-battery", "correct-horse-battery")
    expect(await screen.findByRole("alert")).toHaveTextContent("A user with this email already exists")
  })
})
