import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router"
import { LoginForm } from "./login-form"

const login = vi.fn()
vi.mock("@/lib/api/auth", () => ({ login: (...a: unknown[]) => login(...a) }))

describe("LoginForm", () => {
  it("applies the 12-character rule before calling the API", async () => {
    render(<MemoryRouter><LoginForm /></MemoryRouter>)
    await userEvent.type(screen.getByLabelText("Email"), "a@b.co")
    await userEvent.type(screen.getByLabelText("Password"), "short")
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }))
    expect(await screen.findByText("Password must be at least 12 characters")).toBeInTheDocument()
    expect(login).not.toHaveBeenCalled()
  })
})
