import type { ModelRead, ModelRetirement } from "@/lib/types"

function formatDate(isoDate: string): string {
  // The date has no time: without UTC it would show the day before in the Americas.
  return new Date(isoDate).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  })
}

export function retirementLabel({ date, shut_down }: ModelRetirement): string {
  return `${shut_down ? "Shut down" : "Shuts down"} ${formatDate(date)}`
}

/** Saved models the provider is turning off. Advice only: nothing is changed. */
export function ModelRetirementNotice({ models }: { models: ModelRead[] }) {
  const retiring = models.filter((m) => m.retirement)
  if (retiring.length === 0) return null

  return (
    <div
      role="region"
      aria-label="Model shutdowns"
      className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm"
    >
      <p className="font-medium">Some saved models stop working when their provider shuts them down.</p>
      <ul className="list-disc space-y-1 pl-5">
        {retiring.map(({ id, model_id, retirement }) => (
          <li key={id}>
            <span className="font-mono text-xs">{model_id}</span>: {retirementLabel(retirement!)}. The
            provider suggests <span className="font-mono text-xs">{retirement!.replacement}</span> (
            <a className="underline" href={retirement!.source} target="_blank" rel="noreferrer">
              announcement
            </a>
            ).
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground">
        Add a replacement and make it the default if needed. Assistants and conversations that use a
        model listed here keep it until someone changes it.
      </p>
    </div>
  )
}
