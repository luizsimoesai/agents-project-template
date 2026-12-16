import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ChatInput } from "./ChatInput"
import type { ModelRead } from "@/lib/types"

const models: ModelRead[] = [
  {
    id: "1", display_name: "Claude", model_id: "anthropic:claude-sonnet-5-5",
    provider: "anthropic", description: null, base_url: null,
    is_active: true, is_default: true,
    created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  },
]

describe("ChatInput", () => {
  it("shows a notice and keeps send disabled when no models exist", async () => {
    render(
      <ChatInput
        onSubmit={vi.fn()}
        models={[]}
      />,
    )
    expect(screen.getByText(/no model configured/i)).toBeInTheDocument()
    await userEvent.type(screen.getByPlaceholderText(/message/i), "hello")
    // Only the send button is present (no model-picker combobox).
    expect(screen.getByRole("button")).toBeDisabled()
  })

  it("sends with Enter, not with Shift+Enter, and nothing while disabled", async () => {
    const onSubmit = vi.fn()
    const view = render(<ChatInput onSubmit={onSubmit} models={models} />)
    const input = screen.getByPlaceholderText(/message/i)
    await userEvent.type(input, "one{Shift>}{Enter}{/Shift}two")
    expect(onSubmit).not.toHaveBeenCalled()
    await userEvent.type(input, "{Enter}")
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith("one\ntwo")
    expect(input).toHaveValue("")
    view.rerender(<ChatInput onSubmit={onSubmit} models={models} disabled />)
    expect(input).toBeDisabled()
  })

  it("enables send after typing when models exist", async () => {
    render(
      <ChatInput
        onSubmit={vi.fn()}
        models={models}
      />,
    )
    expect(screen.queryByText(/no model configured/i)).not.toBeInTheDocument()
    await userEvent.type(screen.getByPlaceholderText(/message/i), "hello")
    expect(screen.getByRole("button")).not.toBeDisabled()
  })
})
