import { useState } from "react"
import type { ToolCallMessagePartProps } from "@assistant-ui/react"
import { CheckCircle2, ChevronDown, ChevronRight, CircleSlash, Loader2, Wrench, XCircle } from "lucide-react"
import { cn } from "@/lib/utils"

function formatArgs(args: Record<string, unknown>): string {
  return Object.entries(args)
    .map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join(", ")
}

function formatResult(result: unknown): string {
  let value = result
  if (typeof result === "string") {
    try {
      value = JSON.parse(result)
    } catch {
      return result
    }
  }
  return typeof value === "string" ? value : JSON.stringify(value, null, 2)
}

/** Any tool call: name, arguments, state and, on click, the result. */
export function ToolFallback({ toolName, args, result, isError, status }: ToolCallMessagePartProps) {
  const [open, setOpen] = useState(false)
  const done = result !== undefined
  const running = !done && status.type === "running"
  const state = isError ? "failed" : done ? "finished" : running ? "running" : "not finished"
  const summary = formatArgs(args ?? {})

  return (
    <div
      className={cn(
        "flex w-fit max-w-full flex-col rounded-md border text-xs font-mono mb-2",
        isError ? "border-destructive/40 bg-destructive/5" : "border-border/60 bg-muted/30",
      )}
    >
      <button
        type="button"
        disabled={!done}
        aria-expanded={done ? open : undefined}
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 px-3 py-1.5 text-left enabled:cursor-pointer enabled:hover:bg-muted/50"
      >
        {isError ? (
          <XCircle size={12} className="shrink-0 text-destructive" />
        ) : done ? (
          <CheckCircle2 size={12} className="shrink-0 text-brand-text" />
        ) : running ? (
          <Loader2 size={12} className="shrink-0 text-brand-text animate-spin" />
        ) : (
          <CircleSlash size={12} className="shrink-0 text-muted-foreground" />
        )}
        <span className="sr-only">Tool {state}:</span>{" "}
        <Wrench size={11} className="shrink-0 text-muted-foreground" />
        <span className={cn("font-semibold tracking-wide", isError && "text-destructive")}>{toolName}</span>{" "}
        {summary && <span className="text-muted-foreground truncate max-w-[220px]">{summary}</span>}
        {done && (
          <span className="ml-auto shrink-0 text-muted-foreground">
            {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          </span>
        )}
      </button>
      {open && done && (
        <pre
          tabIndex={0}
          className="border-t border-border/40 px-3 py-2 text-[11px] whitespace-pre-wrap break-words max-h-48 overflow-y-auto"
        >
          {formatResult(result)}
        </pre>
      )}
    </div>
  )
}
