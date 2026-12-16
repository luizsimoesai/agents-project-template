import { useState } from "react"
import { Button } from "@/components/ui/button"

interface ApprovalButtonsProps {
  /** What is being decided, for screen readers: "send_email". */
  subject: string
  onDecide: (approved: boolean) => Promise<void> | void
}

/** Approve and Reject. One answer only: a second click must not decide twice. */
export function ApprovalButtons({ subject, onDecide }: ApprovalButtonsProps) {
  const [decided, setDecided] = useState(false)

  async function decide(approved: boolean) {
    setDecided(true)
    try {
      await onDecide(approved)
    } catch {
      // The request did not go through (the chat says why): allow another try.
      setDecided(false)
    }
  }

  return (
    <div role="group" aria-label={`Decision on ${subject}`} className="flex gap-2">
      <Button size="sm" disabled={decided} onClick={() => decide(true)}>
        Approve
      </Button>
      <Button size="sm" variant="outline" disabled={decided} onClick={() => decide(false)}>
        Reject
      </Button>
    </div>
  )
}
