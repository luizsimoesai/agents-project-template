import { describe, it, expect } from "vitest"
import { passwordSchema, passwordWithConfirmation } from "./password"

describe("passwordSchema", () => {
  it("rejects 11 characters", () => {
    const r = passwordSchema.safeParse("a".repeat(11))
    expect(r.success).toBe(false)
    expect(r.error?.issues[0]?.message).toBe("Password must be at least 12 characters")
  })

  it("accepts 12 characters with no composition rules", () => {
    expect(passwordSchema.safeParse("aaaaaaaaaaaa").success).toBe(true)
  })

  it("rejects more than 72 bytes", () => {
    const r = passwordSchema.safeParse("é".repeat(37))
    expect(r.success).toBe(false)
    expect(r.error?.issues[0]?.message).toBe("Password must be at most 72 bytes")
  })
})

describe("passwordWithConfirmation", () => {
  it("attaches a mismatch to confirmPassword", () => {
    const r = passwordWithConfirmation().safeParse({
      password: "a".repeat(12),
      confirmPassword: "b".repeat(12),
    })
    expect(r.success).toBe(false)
    expect(r.error?.issues[0]?.path).toEqual(["confirmPassword"])
    expect(r.error?.issues[0]?.message).toBe("Passwords do not match")
  })

  it("accepts matching passwords", () => {
    const pw = "c".repeat(12)
    expect(passwordWithConfirmation().safeParse({ password: pw, confirmPassword: pw }).success).toBe(true)
  })
})
