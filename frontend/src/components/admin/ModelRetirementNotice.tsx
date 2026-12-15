import { canonicalModelId, retirementLabel } from "@/lib/model-retirement"
import type { ModelRead, RetiringModelUsage } from "@/lib/types"

interface Props {
  models: ModelRead[]
  /** Counts from the server; undefined while loading or when it failed. */
  usage?: RetiringModelUsage[]
}

function usageLabel(assistants: number): string {
  if (assistants === 0) return "No assistant uses it."
  return assistants === 1 ? "1 assistant uses it." : `${assistants} assistants use it.`
}

/** Models in use that the provider is turning off. Advice only: nothing is changed. */
export function ModelRetirementNotice({ models, usage }: Props) {
  // An assistant can also point at a model that is no longer in the catalogue.
  const retiring = new Map((usage ?? []).map((u) => [u.model_id, u.retirement]))
  for (const { model_id, retirement } of models) {
    if (retirement) retiring.set(canonicalModelId(model_id), retirement)
  }
  if (retiring.size === 0) return null
  const assistants = new Map((usage ?? []).map((u) => [u.model_id, u.assistants]))

  return (
    <div
      role="region"
      aria-label="Model shutdowns"
      className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm"
    >
      <p className="font-medium">Some models stop working when their provider shuts them down.</p>
      <ul className="list-disc space-y-1 pl-5">
        {[...retiring].map(([modelId, retirement]) => (
          <li key={modelId}>
            <span className="font-mono text-xs">{modelId}</span>: {retirementLabel(retirement)}. The
            provider suggests <span className="font-mono text-xs">{retirement.replacement}</span> (
            <a className="underline" href={retirement.source} target="_blank" rel="noreferrer">
              announcement
            </a>
            ).{usage && <strong> {usageLabel(assistants.get(modelId) ?? 0)}</strong>}
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground">
        Add a replacement and make it the default if needed. Assistants and conversations that use a
        model listed here keep it until someone changes it. The count covers everyone&apos;s
        assistants, not models picked inside a conversation.
      </p>
    </div>
  )
}
