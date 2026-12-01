import { z } from "zod"

// Mirrors backend/src/schemas/password.py — keep both in sync.
export const MIN_PASSWORD_LENGTH = 12
export const MAX_PASSWORD_BYTES = 72

export const passwordSchema = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`)
  .refine((v) => new TextEncoder().encode(v).length <= MAX_PASSWORD_BYTES, {
    message: `Password must be at most ${MAX_PASSWORD_BYTES} bytes`,
  })

export function passwordWithConfirmation() {
  return z
    .object({ password: passwordSchema, confirmPassword: z.string() })
    .refine((d) => d.password === d.confirmPassword, {
      message: "Passwords do not match",
      path: ["confirmPassword"],
    })
}
