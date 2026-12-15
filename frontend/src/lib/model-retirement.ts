import type { ModelRetirement } from "@/lib/types"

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
