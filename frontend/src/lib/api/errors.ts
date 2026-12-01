/** Throw an Error carrying the backend's `detail` (string or 422 list). */
export async function throwOnError(res: Response, fallback: string): Promise<never> {
  let detail = fallback
  try {
    const err = await res.json()
    if (typeof err.detail === "string") detail = err.detail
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
