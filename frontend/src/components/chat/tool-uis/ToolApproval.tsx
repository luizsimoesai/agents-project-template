import type { ToolCallMessagePartProps } from "@assistant-ui/react"
import { ApprovalButtons } from "../ApprovalButtons"

/** A tool call that waits for a person: what it will do, and the decision. */
export function ToolApproval({ toolName, args, approval, respondToApproval }: ToolCallMessagePartProps) {
  return (
    <section
      aria-label={`Approval request: ${toolName}`}
      className="mb-3 space-y-2 rounded-lg border border-[#2a9d8f]/50 bg-card p-3"
    >
      <p>{approval?.prompt ?? `The assistant wants to use ${toolName}.`}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs leading-5">
        {Object.entries(args ?? {}).map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="font-mono text-muted-foreground">{name}</dt>
            <dd className="min-w-0 whitespace-pre-wrap break-words">
              {typeof value === "string" ? value : JSON.stringify(value)}
            </dd>
          </div>
        ))}
      </dl>
      {approval?.approved === undefined ? (
        <ApprovalButtons subject={toolName} onDecide={(approved) => respondToApproval({ approved })} />
      ) : (
        <p className="text-xs text-muted-foreground">
          {approval.approved ? "Approved." : "Rejected."}
        </p>
      )}
    </section>
  )
}
