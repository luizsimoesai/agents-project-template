import type { ToolCallMessagePartProps } from "@assistant-ui/react"
import { CheckCircle2, Circle, CircleDot } from "lucide-react"
import { cn } from "@/lib/utils"
import { ToolFallback } from "./ToolFallback"

const STATUSES = {
  completed: { label: "Done", Icon: CheckCircle2, className: "text-brand-text" },
  in_progress: { label: "In progress", Icon: CircleDot, className: "text-brand-text" },
  pending: { label: "To do", Icon: Circle, className: "text-muted-foreground" },
}

interface Todo {
  content?: string
  status?: string
}

/** `write_todos`: the plan as the agent left it at this point. */
export function TodoList(props: ToolCallMessagePartProps) {
  // Arguments stream in, so a todo can still be missing its fields.
  const { todos } = props.args as { todos?: Todo[] }
  if (props.isError || !Array.isArray(todos)) return <ToolFallback {...props} />

  return (
    <section aria-label="Plan" className="mb-3 rounded-md border border-border/60 bg-muted/30 px-3 py-2">
      <p className="font-mono text-xs font-semibold">Plan</p>
      <ul className="mt-1 space-y-1">
        {todos.map((todo, i) => {
          const status = STATUSES[todo?.status as keyof typeof STATUSES] ?? STATUSES.pending
          return (
            <li key={i} className="flex items-start gap-2 leading-5">
              <status.Icon size={14} className={cn("mt-0.5 shrink-0", status.className)} />
              <span className="sr-only">{status.label}:</span>
              <span className={cn(todo?.status === "completed" && "text-muted-foreground line-through")}>
                {todo?.content}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
