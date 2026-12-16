import type { ReasoningMessagePartProps } from "@assistant-ui/react"

/** Closed by default. Providers that hide their reasoning send an empty part. */
export function Reasoning({ text, status }: ReasoningMessagePartProps) {
  if (!text.trim()) return null
  return (
    <details className="mb-3 rounded-md border border-border/60 bg-muted/30 px-3 py-1.5 text-xs">
      <summary className="cursor-pointer font-mono text-muted-foreground">
        {status.type === "running" ? "Reasoning..." : "Reasoning"}
      </summary>
      <p className="mt-2 whitespace-pre-wrap leading-5 text-muted-foreground">{text}</p>
    </details>
  )
}
