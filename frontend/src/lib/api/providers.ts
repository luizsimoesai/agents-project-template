import { apiClient } from "./client"
import { throwOnError } from "./errors"
import type { ProviderName, ProviderStatus, ProviderTestResult } from "@/lib/types"

export interface ProviderInput {
  apiKey?: string
  baseUrl?: string
}

function credentialBody({ apiKey, baseUrl }: ProviderInput): Record<string, string> {
  const body: Record<string, string> = {}
  if (apiKey) body.api_key = apiKey
  if (baseUrl) body.base_url = baseUrl
  return body
}

export async function fetchProviders(): Promise<ProviderStatus[]> {
  const res = await apiClient("/api/v1/providers")
  if (!res.ok) return throwOnError(res, "Could not load providers")
  return res.json()
}

export async function saveProvider(
  provider: ProviderName,
  input: ProviderInput & { currentPassword: string },
): Promise<ProviderStatus> {
  const res = await apiClient(`/api/v1/providers/${provider}`, {
    method: "PUT",
    body: JSON.stringify({ ...credentialBody(input), current_password: input.currentPassword }),
  })
  if (!res.ok) return throwOnError(res, "Could not save the provider")
  return res.json()
}

export async function deleteProvider(
  provider: ProviderName,
  currentPassword: string,
): Promise<void> {
  const res = await apiClient(`/api/v1/providers/${provider}`, {
    method: "DELETE",
    body: JSON.stringify({ current_password: currentPassword }),
  })
  if (!res.ok) return throwOnError(res, "Could not remove the provider")
}

export async function testProvider(
  provider: ProviderName,
  input: ProviderInput & { model?: string },
): Promise<ProviderTestResult> {
  const body = { ...credentialBody(input), ...(input.model ? { model: input.model } : {}) }
  const res = await apiClient(`/api/v1/providers/${provider}/test`, {
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) return throwOnError(res, "Could not test the connection")
  return res.json()
}
