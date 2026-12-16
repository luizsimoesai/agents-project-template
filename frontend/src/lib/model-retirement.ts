import type { ModelRead, ModelRetirement } from "@/lib/types"

/** Date of an announced shutdown, for people. */
export function formatRetirementDate(isoDate: string): string {
  // The date has no time: without UTC it would show the day before in the Americas.
  return new Date(isoDate).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  })
}

export function retirementLabel({ date, shut_down }: ModelRetirement): string {
  return `${shut_down ? "Shut down" : "Shuts down"} ${formatRetirementDate(date)}`
}

/** "provider/model" and "provider:model" name the same model. */
export function canonicalModelId(modelId: string): string {
  return modelId.replace(/[:/]/, ":")
}

export type CatalogueModel = Pick<ModelRead, "model_id" | "is_active" | "base_url" | "retirement">

/** "openai:gpt-5.6-sol" and "openai:gpt-6.2-sol" are both "openai:gpt-sol". */
function modelLine(modelId: string): string {
  return canonicalModelId(modelId).replace(/-\d[\d.]*(?=-|$)/g, "")
}

/**
 * What the catalogue offers in place of a model that was shut down: the model its
 * provider suggests, else the newest of the same provider and line. Undefined when
 * there is none, or when it is being shut down too.
 */
export function findCatalogueReplacement(
  modelId: string,
  retirement: ModelRetirement,
  catalogue: CatalogueModel[],
): string | undefined {
  const provider = canonicalModelId(modelId).split(":", 1)[0]
  const suggested = `${provider}:${retirement.replacement}`
  const ids = catalogue
    .filter((m) => m.is_active && !m.base_url && !m.retirement)
    .map((m) => m.model_id)
  return (
    ids.find((id) => canonicalModelId(id) === suggested) ??
    ids
      .filter((id) => modelLine(id) === modelLine(suggested))
      .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))[0]
  )
}
