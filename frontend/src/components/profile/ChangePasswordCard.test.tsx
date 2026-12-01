import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router"
import { ChangePasswordCard } from "./ChangePasswordCard"

const changePassword = vi.fn()
vi.mock("@/lib/api/auth", () => ({ changePassword: (...a: unknown[]) => changePassword(...a) }))

describe("ChangePasswordCard", () => {
  it("rejects a new password shorter than 12 characters", async () => {
    render(<MemoryRouter><ChangePasswordCard /></MemoryRouter>)
    await userEvent.type(screen.getByLabelText("Current password"), "old-password-123")
    await userEvent.type(screen.getByLabelText("New password"), "elevenchars")
    await userEvent.type(screen.getByLabelText("Confirm new password"), "elevenchars")
    await userEvent.click(screen.getByRole("button", { name: "change password" }))
    expect(await screen.findByText("Password must be at least 12 characters")).toHaveAttribute(
      "id",
      "newPassword-error",
    )
    expect(changePassword).not.toHaveBeenCalled()
  })
})
