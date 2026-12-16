import { describe, expect, it } from "vitest"
import { describeRunError } from "./run-errors"

function streamError(name: string, message = `${name}: execution failed`) {
  const err = new Error(message)
  err.name = name
  return err
}

describe("describeRunError", () => {
  it.each([
    ["MissingCredentialError", /No API key is configured .* Admin → Providers/],
    ["UndecryptableCredentialError", /cannot be decrypted.*Admin → Providers/],
    ["ModelNotAvailableError", /not available.*Admin → Models/],
    ["ContextOverflowError", /do not fit.*context_window in Admin → Models/],
  ])("explains %s", (name, expected) => {
    expect(describeRunError(streamError(name))).toMatch(expected)
  })

  it("names a model that was shut down, the date and its replacement", () => {
    const model = {
      model_id: "openai:gpt-4o",
      retirement: { date: "2027-01-14", replacement: "gpt-6-luna", source: "", shut_down: true },
    }
    const text = describeRunError(streamError("ModelShutDownError"), model)
    expect(text).toContain("openai:gpt-4o was shut down by its provider on Jan 14, 2027")
    expect(text).toContain("suggests gpt-6-luna")
    // A model people can pick right away comes before the provider's suggestion.
    const luna = { model_id: "openai:gpt-6-luna", is_active: true, base_url: null }
    expect(describeRunError(streamError("ModelShutDownError"), model, [luna])).toMatch(
      /on Jan 14, 2027\. Pick another model: we suggest openai:gpt-6-luna\.$/,
    )
    // Not in the catalogue this user sees: still not the generic message.
    expect(describeRunError(streamError("ModelShutDownError"))).toMatch(/was shut down/)
    // Other errors of the same model keep their own text.
    expect(describeRunError(streamError("MissingCredentialError"), model)).toMatch(/No API key/)
  })

  it("reads the event Aegra sends when a run fails mid-stream", () => {
    const event = (error: string) => ({ error, message: `${error}: execution failed` })
    expect(describeRunError(event("MissingCredentialError"))).toMatch(/No API key/)
    expect(describeRunError({ message: "MissingCredentialError: execution failed" })).toMatch(/No API key/)
    expect(describeRunError(event("RuntimeError"))).toMatch(/could not answer/)
    expect(describeRunError(null)).toMatch(/could not answer/)
  })

  it("reads the type from Aegra's 'Type: execution failed' message too", () => {
    expect(describeRunError(new Error("MissingCredentialError: execution failed"))).toMatch(
      /No API key is configured/,
    )
  })

  it("falls back to a generic, readable message", () => {
    expect(describeRunError(streamError("ResponseError"))).toBe(
      "The assistant could not answer. Try again, or ask an admin to check this model and its provider.",
    )
    expect(describeRunError("weird")).toMatch(/could not answer/)
  })
})
