import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  deleteProvider,
  fetchProviders,
  saveProvider,
  testProvider,
  type ProviderInput,
} from "@/lib/api/providers"
import { SETUP_STATUS_KEY } from "@/lib/hooks/useSetup"
import type { ProviderName } from "@/lib/types"

export const PROVIDERS_KEY = ["providers"]

export function useProviders() {
  return useQuery({ queryKey: PROVIDERS_KEY, queryFn: fetchProviders })
}

function useInvalidateProviders() {
  const qc = useQueryClient()
  return () => {
    qc.invalidateQueries({ queryKey: PROVIDERS_KEY })
    qc.invalidateQueries({ queryKey: SETUP_STATUS_KEY })
    qc.invalidateQueries({ queryKey: ["setup", "catalog"] })
  }
}

export function useSaveProvider() {
  const invalidate = useInvalidateProviders()
  return useMutation({
    mutationFn: ({
      provider,
      ...input
    }: ProviderInput & { provider: ProviderName; currentPassword: string }) =>
      saveProvider(provider, input),
    onSuccess: invalidate,
  })
}

export function useDeleteProvider() {
  const invalidate = useInvalidateProviders()
  return useMutation({
    mutationFn: ({ provider, currentPassword }: { provider: ProviderName; currentPassword: string }) =>
      deleteProvider(provider, currentPassword),
    onSuccess: invalidate,
  })
}

export function useTestProvider() {
  return useMutation({
    mutationFn: ({
      provider,
      ...input
    }: ProviderInput & { provider: ProviderName; model?: string }) => testProvider(provider, input),
  })
}
