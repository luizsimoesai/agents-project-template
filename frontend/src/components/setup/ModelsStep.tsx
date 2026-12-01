import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useApplyModels, useCatalog } from "@/lib/hooks/useSetup"
import type { CatalogEntry } from "@/lib/types"

interface ModelsStepProps {
  ollamaModel?: string
  onDone: () => void
  onBack: () => void
}

export function ModelsStep({ ollamaModel, onDone, onBack }: ModelsStepProps) {
  const { data: catalog, isLoading, isError, error } = useCatalog(ollamaModel)

  return (
    <section aria-labelledby="models-heading" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="models-heading" className="text-lg font-semibold">
          Pick models
        </h2>
        <p className="text-sm text-muted-foreground">
          Models for the providers you connected. Everyone can choose among the selected ones.
        </p>
      </div>
      {isLoading && <Skeleton className="h-32 w-full" />}
      {isError && (
        <p role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      )}
      {catalog && catalog.length === 0 && (
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            No models are available for the connected providers. Go back and connect another
            provider, or enter an Ollama model name.
          </p>
          <Button type="button" variant="outline" onClick={onBack}>
            Back
          </Button>
        </div>
      )}
      {catalog && catalog.length > 0 && (
        <ModelPicker catalog={catalog} onDone={onDone} onBack={onBack} />
      )}
    </section>
  )
}

function ModelPicker({
  catalog,
  onDone,
  onBack,
}: {
  catalog: CatalogEntry[]
  onDone: () => void
  onBack: () => void
}) {
  const apply = useApplyModels()
  const [checked, setChecked] = useState(() => new Set(catalog.map((m) => m.model_id)))
  const [defaultId, setDefaultId] = useState(
    () => catalog.find((m) => m.is_default)?.model_id ?? catalog[0]!.model_id,
  )
  const [error, setError] = useState<string | null>(null)

  function toggle(id: string) {
    const next = new Set(checked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setChecked(next)
    // The default must be one of the selected models.
    if (!next.has(defaultId)) {
      const first = catalog.find((m) => next.has(m.model_id))
      if (first) setDefaultId(first.model_id)
    }
    if (next.size > 0) setError(null)
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    const selected = catalog.filter((m) => checked.has(m.model_id))
    if (selected.length === 0) {
      setError("Select at least one model.")
      return
    }
    await apply.mutateAsync({
      models: selected.map(({ model_id, display_name, provider, description }) => ({
        model_id,
        display_name,
        provider,
        description,
      })),
      defaultModelId: checked.has(defaultId) ? defaultId : selected[0]!.model_id,
    })
    onDone()
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div
        role="group"
        aria-label="Models"
        aria-describedby={error ? "models-error" : undefined}
        className="flex flex-col divide-y rounded-lg border"
      >
        {catalog.map((m) => {
          const isChecked = checked.has(m.model_id)
          const checkboxId = `model-${m.model_id}`
          return (
            <div key={m.model_id} className="flex items-start gap-3 p-3">
              <input
                id={checkboxId}
                type="checkbox"
                aria-describedby={m.description ? `${checkboxId}-desc` : undefined}
                checked={isChecked}
                onChange={() => toggle(m.model_id)}
                className="mt-1 size-4 accent-primary"
              />
              <div className="flex min-w-0 flex-1 flex-col">
                <label htmlFor={checkboxId} className="text-sm font-medium">
                  {m.display_name}
                </label>
                {m.description && (
                  <span id={`${checkboxId}-desc`} className="text-xs text-muted-foreground">
                    {m.description}
                  </span>
                )}
              </div>
              <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                <input
                  type="radio"
                  name="default-model"
                  aria-label={`Make ${m.display_name} the default`}
                  checked={defaultId === m.model_id}
                  disabled={!isChecked}
                  onChange={() => setDefaultId(m.model_id)}
                  className="accent-primary"
                />
                <span aria-hidden>Default model</span>
              </label>
            </div>
          )
        })}
      </div>
      {error && (
        <p id="models-error" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {apply.isError && (
        <p role="alert" className="text-sm text-destructive">
          {apply.error.message}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        <Button type="button" variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button type="submit" disabled={apply.isPending}>
          {apply.isPending ? "Saving…" : "Save and continue"}
        </Button>
      </div>
    </form>
  )
}
