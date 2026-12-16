import { vi } from "vitest"

/** Stands in for the LangGraph SDK client: `vi.mock("@/lib/api/langgraph", …)`. */
export const fakeClient = {
  threads: { getState: vi.fn(), getHistory: vi.fn() },
  runs: { stream: vi.fn(), cancel: vi.fn() },
}

export const human = (id: string, content: string) => ({ id, type: "human" as const, content })
export const ai = (id: string, content: unknown, extra: object = {}) => ({
  id, type: "ai" as const, content, tool_calls: [], ...extra,
})

type Event = { event: string; data: unknown }
type Sent = {
  input: { messages: { id: string; type: "human"; content: string }[] } | null
  signal: AbortSignal
  onRunCreated: (run: { run_id: string }) => void
  checkpointId?: string
  command?: unknown
  config?: { configurable: Record<string, unknown> }
}

/** Payloads of the runs started so far. */
export const sentRuns = () => fakeClient.runs.stream.mock.calls.map((call) => call[2] as Sent)

/** The next run streams these events. A function receives what was sent. */
export function nextRun(events: Event[] | ((sent: Sent) => Event[]), { hang = false } = {}) {
  fakeClient.runs.stream.mockImplementationOnce(async function* (_thread: string, _assistant: string, sent: Sent) {
    sent.onRunCreated({ run_id: "run-1" })
    yield* typeof events === "function" ? events(sent) : events
    if (hang) {
      await new Promise((_, reject) => {
        const stop = () => reject(new DOMException("Aborted", "AbortError"))
        sent.signal.addEventListener("abort", stop)
      })
    }
  })
}

/** A plain answer, on top of `history`. */
export function nextReply(text: string, history: unknown[] = [], extra: object = {}) {
  nextRun(({ input }) => [
    { event: "values", data: { messages: [...history, ...(input?.messages ?? []), ai(`ai-${text}`, text, extra)] } },
  ])
}

export function storedConversation(messages: unknown[], tasks: unknown[] = []) {
  fakeClient.threads.getState.mockResolvedValue({ values: { messages }, tasks })
}

export function resetFakeClient() {
  for (const group of Object.values(fakeClient)) {
    for (const fn of Object.values(group)) fn.mockReset()
  }
  fakeClient.runs.cancel.mockResolvedValue(undefined)
  storedConversation([])
}
