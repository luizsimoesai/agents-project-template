import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { PasswordField } from "./PasswordField"

describe("PasswordField", () => {
  it("toggles visibility with the Show password button", async () => {
    render(<PasswordField id="pw" label="Password" />)
    const input = screen.getByLabelText("Password")
    expect(input).toHaveAttribute("type", "password")
    const toggle = screen.getByRole("button", { name: "Show password" })
    expect(toggle).toHaveAttribute("aria-pressed", "false")
    expect(toggle).toHaveAttribute("aria-controls", "pw")
    await userEvent.click(toggle)
    expect(input).toHaveAttribute("type", "text")
    expect(toggle).toHaveAttribute("aria-pressed", "true")
  })

  it("links the error message to the input", () => {
    render(<PasswordField id="pw" label="Password" error="Too short" />)
    const input = screen.getByLabelText("Password")
    expect(input).toHaveAttribute("aria-invalid", "true")
    expect(input).toHaveAttribute("aria-describedby", "pw-error")
    expect(screen.getByText("Too short")).toHaveAttribute("id", "pw-error")
  })

  it("has no error wiring when valid", () => {
    render(<PasswordField id="pw" label="Password" />)
    const input = screen.getByLabelText("Password")
    expect(input).not.toHaveAttribute("aria-describedby")
    expect(input).toHaveAttribute("aria-invalid", "false")
  })
})
