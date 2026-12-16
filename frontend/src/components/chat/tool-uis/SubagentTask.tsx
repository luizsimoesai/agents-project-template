import type { ToolCallMessagePartProps } from "@assistant-ui/react"
import { Bot, Loader2 } from "lucide-react"
import { ToolFallback } from "./ToolFallback"

/** `task`: work handed to a subagent. Only its final answer comes back. */
export function SubagentTask(props: ToolCallMessagePartProps) {
  const { description, subagent_type } = props.args as { description?: string; subagent_type?: string }
  const { result, isError, status } = props
  if (isError || !description) return <ToolFallback {...props} />

  return (
    <section
      aria-label={`Subagent ${subagent_type ?? ""}`.trim()}
      className="mb-3 rounded-md border border-border/60 bg-muted/30 px-3 py-2"
    >
      <p className="flex items-center gap-2 font-mono text-xs">
        <Bot size={14} className="shrink-0 text-brand-text" />
        <span className="font-semibold">{subagent_type ?? "subagent"}</span>
        <span className="text-muted-foreground">
          {result !== undefined ? "finished" : status.type === "running" ? "working..." : "not finished"}
        </span>
        {result === undefined && status.type === "running" && (
          <Loader2 size={12} className="animate-spin text-brand-text" />
        )}
      </p>
      <p className="mt-1 whitespace-pre-wrap leading-5 text-muted-foreground">{description}</p>
      {result !== undefined && (
        <details className="mt-1 text-xs">
          <summary className="cursor-pointer font-mono text-muted-foreground">Result</summary>
          <p className="mt-1 whitespace-pre-wrap leading-5">
            {typeof result === "string" ? result : JSON.stringify(result, null, 2)}
          </p>
        </details>
      )}
    </section>
  )
}
