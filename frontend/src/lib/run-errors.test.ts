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
