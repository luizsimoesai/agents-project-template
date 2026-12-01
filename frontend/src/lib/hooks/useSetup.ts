import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { applyModels, fetchCatalog, fetchSetupStatus, updateProgress } from "@/lib/api/setup"
import { MODELS_KEY } from "@/lib/hooks/useModels"
import type { CatalogEntryIn, OnboardingStatus, OnboardingStep } from "@/lib/types"

export const SETUP_STATUS_KEY = ["setup", "status"]

export function useSetupStatus() {
  return useQuery({ queryKey: SETUP_STATUS_KEY, queryFn: fetchSetupStatus, retry: false })
}

export function useUpdateProgress() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ status, step }: { status: OnboardingStatus; step: OnboardingStep }) =>
      updateProgress(status, step),
    onSuccess: (data) => qc.setQueryData(SETUP_STATUS_KEY, data),
  })
}

export function useCatalog(ollamaModel?: string, enabled = true) {
  return useQuery({
    queryKey: ["setup", "catalog", ollamaModel ?? null],
    queryFn: () => fetchCatalog(ollamaModel),
    enabled,
  })
}

export function useApplyModels() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ models, defaultModelId }: { models: CatalogEntryIn[]; defaultModelId: string }) =>
      applyModels(models, defaultModelId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: SETUP_STATUS_KEY })
      qc.invalidateQueries({ queryKey: ["setup", "catalog"] })
      qc.invalidateQueries({ queryKey: MODELS_KEY })
    },
  })
}
