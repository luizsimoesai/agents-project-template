import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { AdminUserTable } from "./AdminUserTable"
import { json, renderSetup } from "@/components/setup/test-utils"
import { useAuthStore } from "@/lib/store/auth"

const ME = { id: "1", name: "Ada", email: "ada@example.com", is_admin: true, is_active: true, created_at: "2026-01-01T00:00:00Z" }
const BOB = { id: "2", name: "Bob", email: "bob@example.com", is_admin: false, is_active: true, created_at: "2026-01-01T00:00:00Z" }

let roleCalls: { url: string; body: { is_admin: boolean; current_password: string } }[] = []

beforeEach(() => {
  roleCalls = []
  useAuthStore.setState({ accessToken: "tok", user: ME })
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith("/role")) {
        const body = JSON.parse(String(init?.body))
        roleCalls.push({ url, body })
        if (body.current_password !== "correct-horse-battery") {
          return json({ detail: "Password confirmation failed" }, 403)
        }
        if (url.includes("/users/1/") && body.is_admin === false) {
          return json({ detail: "At least one admin is required" }, 409)
        }
        return json({ ...BOB, is_admin: body.is_admin })
      }
      return json([ME, BOB])
    }),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  useAuthStore.setState({ accessToken: null, user: null })
})

function row(name: string) {
  return screen.getByRole("row", { name: new RegExp(name) })
}

async function confirmWith(password: string) {
  const dialog = await screen.findByRole("dialog", { name: "Confirm your password" })
  const field = within(dialog).getByLabelText("Current password")
  await userEvent.clear(field)
  await userEvent.type(field, password)
  await userEvent.click(within(dialog).getByRole("button", { name: "Confirm" }))
  return dialog
}

describe("AdminUserTable roles", () => {
  it("promotes a user after the password is confirmed", async () => {
    renderSetup(<AdminUserTable />)
    await screen.findByText("bob@example.com")
    await userEvent.click(within(row("Bob")).getByRole("button", { name: "Make admin" }))
    const dialog = await confirmWith("wrong-password-1")
    expect(await within(dialog).findByText("Password confirmation failed")).toBeInTheDocument()
    await confirmWith("correct-horse-battery")
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(roleCalls.at(-1)).toEqual({
      url: expect.stringMatching(/\/api\/v1\/users\/2\/role$/),
      body: { is_admin: true, current_password: "correct-horse-battery" },
    })
  })

  it("shows the last-admin error when removing your own admin role", async () => {
    renderSetup(<AdminUserTable />)
    await screen.findByText("ada@example.com")
    await userEvent.click(within(row("Ada")).getByRole("button", { name: "Remove admin" }))
    const dialog = await confirmWith("correct-horse-battery")
    expect(await within(dialog).findByText("At least one admin is required")).toBeInTheDocument()
  })
})
