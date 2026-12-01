import { TriangleAlert } from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"
import { ProviderCard } from "@/components/setup/ProviderCard"
import { useProviders } from "@/lib/hooks/useProviders"

export function AdminProviders() {
  const { data: providers, isLoading, isError, error } = useProviders()

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <p className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
        <TriangleAlert size={16} aria-hidden className="mt-0.5 shrink-0 text-amber-600" />
        Keep a copy of SECRETS_ENCRYPTION_KEY. Without it, stored keys cannot be decrypted.
      </p>
      {isLoading && <Skeleton className="h-40 w-full" />}
      {isError && (
        <p role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      )}
      {providers?.map((p) => (
        <ProviderCard key={p.provider} provider={p} />
      ))}
    </div>
  )
}
