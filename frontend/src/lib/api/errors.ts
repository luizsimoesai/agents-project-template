/**
 * Throw an Error with the backend's message. Two shapes reach us: FastAPI's
 * `{detail}` (string, or a list for 422) and, for HTTPExceptions raised under
 * Aegra, `{error, message}`.
 */
export async function throwOnError(res: Response, fallback: string): Promise<never> {
  let detail = fallback
  try {
    const err = await res.json()
    if (typeof err.detail === "string") detail = err.detail
    else if (typeof err.message === "string" && err.message) detail = err.message
    else if (Array.isArray(err.detail) && err.detail.length > 0) {
      detail = err.detail
        .map((d: { msg?: string }) => String(d.msg ?? "").replace(/^Value error, /, ""))
        .filter(Boolean)
        .join("; ") || fallback
    }
  } catch {
    // non-JSON body, use fallback
  }
  throw new Error(detail)
}
