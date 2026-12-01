import { describe, expect, it } from "vitest"
import { throwOnError } from "./errors"

function res(body: unknown, status = 400) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status })
}

describe("throwOnError", () => {
  it("reads FastAPI's detail string", async () => {
    await expect(throwOnError(res({ detail: "Nope" }), "fallback")).rejects.toThrow("Nope")
  })

  it("reads Aegra's {error, message} shape", async () => {
    await expect(
      throwOnError(res({ error: "forbidden", message: "Password confirmation failed", details: null }, 403), "fallback"),
    ).rejects.toThrow("Password confirmation failed")
  })

  it("flattens 422 lists", async () => {
    await expect(
      throwOnError(res({ detail: [{ msg: "Value error, Too short" }, { msg: "Bad" }] }, 422), "fallback"),
    ).rejects.toThrow("Too short; Bad")
  })

  it("falls back on non-JSON bodies", async () => {
    await expect(throwOnError(res("Internal Server Error", 500), "fallback")).rejects.toThrow("fallback")
  })
})
