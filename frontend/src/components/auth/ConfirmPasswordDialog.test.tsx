import { describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ConfirmPasswordDialog } from "./ConfirmPasswordDialog"

describe("ConfirmPasswordDialog", () => {
  it("passes the typed password and closes on success", async () => {
    const onConfirm = vi.fn(async () => {})
    const onOpenChange = vi.fn()
    render(<ConfirmPasswordDialog open onConfirm={onConfirm} onOpenChange={onOpenChange} />)
    expect(screen.getByRole("dialog", { name: "Confirm your password" })).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText("Current password"), "correct-horse-battery")
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }))
    expect(onConfirm).toHaveBeenCalledWith("correct-horse-battery")
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it("stays open and shows the server error on a wrong password", async () => {
    const onOpenChange = vi.fn()
    const onConfirm = vi.fn(async () => {
      throw new Error("Password confirmation failed")
    })
    render(<ConfirmPasswordDialog open onConfirm={onConfirm} onOpenChange={onOpenChange} />)
    await userEvent.type(screen.getByLabelText("Current password"), "wrong-password-1")
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }))
    const error = await screen.findByText("Password confirmation failed")
    expect(screen.getByLabelText("Current password").getAttribute("aria-describedby")).toContain(
      error.id,
    )
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })

  it("requires a password", async () => {
    const onConfirm = vi.fn(async () => {})
    render(<ConfirmPasswordDialog open onConfirm={onConfirm} onOpenChange={() => {}} />)
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }))
    expect(await screen.findByText("Enter your password")).toBeInTheDocument()
    expect(onConfirm).not.toHaveBeenCalled()
  })
})
