import { API_URL, apiClient } from "./client"
import { throwOnError } from "./errors"
import type {
  CatalogEntry,
  CatalogEntryIn,
  ModelRead,
  OnboardingStatus,
  OnboardingStep,
  SetupStatus,
} from "@/lib/types"

/** Public: no Bearer token, so it works before anyone has signed in. */
export async function fetchSetupStatus(): Promise<SetupStatus> {
  const res = await fetch(`${API_URL}/api/v1/setup/status`, { credentials: "include" })
  if (!res.ok) return throwOnError(res, "Could not load setup status")
  return res.json()
}

export async function updateProgress(
  status: OnboardingStatus,
  step: OnboardingStep,
): Promise<SetupStatus> {
  const res = await apiClient("/api/v1/setup/progress", {
    method: "PATCH",
    body: JSON.stringify({ status, step }),
  })
  if (!res.ok) return throwOnError(res, "Could not save setup progress")
  return res.json()
}

export async function fetchCatalog(ollamaModel?: string): Promise<CatalogEntry[]> {
  const query = ollamaModel ? `?${new URLSearchParams({ ollama_model: ollamaModel })}` : ""
  const res = await apiClient(`/api/v1/setup/catalog${query}`)
  if (!res.ok) return throwOnError(res, "Could not load the model catalogue")
  return res.json()
}

export async function applyModels(
  models: CatalogEntryIn[],
  defaultModelId: string,
): Promise<ModelRead[]> {
  const res = await apiClient("/api/v1/setup/models", {
    method: "POST",
    body: JSON.stringify({ models, default_model_id: defaultModelId }),
  })
  if (!res.ok) return throwOnError(res, "Could not save the models")
  return res.json()
}
