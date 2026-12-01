import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useProviders } from "@/lib/hooks/useProviders"
import { ProviderCard, isConfigured } from "./ProviderCard"

interface ProvidersStepProps {
  /** Called with the Ollama model name (if any) when the admin continues. */
  onContinue: (ollamaModel?: string) => void
  initialOllamaModel?: string
  busy?: boolean
}

export function ProvidersStep({ onContinue, initialOllamaModel = "", busy = false }: ProvidersStepProps) {
  const { data: providers, isLoading, isError, error } = useProviders()
  const [ollamaModel, setOllamaModel] = useState(initialOllamaModel)
  const ready = (providers ?? []).some(isConfigured)

  return (
    <section aria-labelledby="providers-heading" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="providers-heading" className="text-lg font-semibold">
          Connect a model provider
        </h2>
        <p className="text-sm text-muted-foreground">
          Keys are encrypted before they are stored and are never shown again in full.
        </p>
      </div>

      {isLoading && <Skeleton className="h-40 w-full" />}
      {isError && (
        <p role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      )}

      {providers && (
        <div
          role="group"
          aria-label="Model providers"
          aria-describedby={ready ? undefined : "providers-error"}
          className="flex flex-col gap-3"
        >
          {providers.map((p) => (
            <ProviderCard
              key={p.provider}
              provider={p}
              ollamaModel={ollamaModel}
              onOllamaModelChange={setOllamaModel}
            />
          ))}
        </div>
      )}

      {providers && !ready && (
        <p id="providers-error" className="text-sm text-destructive">
          Connect at least one provider to continue.
        </p>
      )}
      <Button
        type="button"
        disabled={!ready || busy}
        onClick={() => onContinue(ollamaModel.trim() || undefined)}
      >
        Continue
      </Button>
    </section>
  )
}
