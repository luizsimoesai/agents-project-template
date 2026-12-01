import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router"
import SignupPage from "./SignupPage"

vi.mock("@/lib/api/auth", () => ({ apiRegister: vi.fn() }))

function fill(label: string, value: string) {
  return userEvent.type(screen.getByLabelText(label), value)
}

describe("SignupPage", () => {
  it("requires 12 characters and a matching confirmation, linked to the fields", async () => {
    render(<MemoryRouter><SignupPage /></MemoryRouter>)
    await fill("Name", "Alice")
    await fill("Email", "alice@example.com")
    await fill("Password", "short")
    await fill("Confirm password", "different")
    await userEvent.click(screen.getByRole("button", { name: "Create account" }))
    expect(await screen.findByText("Password must be at least 12 characters")).toHaveAttribute(
      "id",
      "password-error",
    )
    expect(screen.getByText("Passwords do not match")).toHaveAttribute("id", "confirmPassword-error")
  })
})
