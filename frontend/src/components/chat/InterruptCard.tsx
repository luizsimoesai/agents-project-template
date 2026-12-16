import { useAuiState } from "@assistant-ui/react"
import { useLangGraphInterruptState, useLangGraphSendCommand } from "@assistant-ui/react-langgraph"
import { ApprovalButtons } from "./ApprovalButtons"

/** LangChain's middleware wants one decision per request; a plain `interrupt()` gets a boolean. */
function resumeValue(value: unknown, approved: boolean): unknown {
  const requests = (value as { action_requests?: unknown } | null)?.action_requests
  if (!Array.isArray(requests)) return approved
  return { decisions: requests.map(() => ({ type: approved ? "approve" : "reject" })) }
}

/**
 * A pause that no tool call shows: a graph's own `interrupt()`, or several at
 * once. Without it the conversation would stop with no explanation.
 */
export function InterruptCard() {
  const interrupt = useLangGraphInterruptState()
  const sendCommand = useLangGraphSendCommand()
  const isHidden = useAuiState(
    (s) =>
      s.thread.isRunning ||
      s.thread.messages.some((m) => m.content.some((part) => part.type === "tool-call" && part.approval)),
  )
  if (!interrupt || isHidden) return null

  const { value, id } = interrupt as { value?: unknown; id?: string }
  return (
    <section
      key={id}
      aria-label="Approval request"
      className="mx-4 mb-3 space-y-2 rounded-lg border border-[#2a9d8f]/50 bg-card p-3 text-sm"
    >
      <p>The assistant is waiting for your decision.</p>
      {value != null && (
        <pre tabIndex={0} className="max-h-48 overflow-auto whitespace-pre-wrap break-words text-xs text-muted-foreground">
          {typeof value === "string" ? value : JSON.stringify(value, null, 2)}
        </pre>
      )}
      <ApprovalButtons
        subject="this request"
        onDecide={(approved) => {
          const answer = resumeValue(value, approved)
          // By id, so the answer reaches this request when there are others.
          return sendCommand({ resume: id ? { [id]: answer } : answer } as never)
        }}
      />
    </section>
  )
}
