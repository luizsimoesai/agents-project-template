import { StrictMode } from "react"
import { act, render, screen, waitFor } from "@testing-library/react"
import { AssistantRuntimeProvider, type AssistantRuntime, useAuiState } from "@assistant-ui/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  ai, fakeClient, human, nextReply, nextRun, resetFakeClient, sentRuns, storedConversation,
} from "./chat-test-utils"
import { findCheckpoint, type SelectedModel } from "./conversation"
import { useChatRuntime } from "./useChatRuntime"

vi.mock("@/lib/api/langgraph", async () => ({
  langgraphClient: (await import("./chat-test-utils")).fakeClient,
}))

let runtime: AssistantRuntime
const onRunError = vi.fn()
const onLoadError = vi.fn()

function Transcript() {
  const text = useAuiState((s) =>
    s.thread.messages
      .map((m) => `${m.role}: ${m.content.map((p) => (p.type === "text" ? p.text : p.type)).join()}`)
      .join(" | "),
  )
  const state = useAuiState((s) => (s.thread.isLoading ? "loading" : s.thread.isRunning ? "running" : "idle"))
  return <p role="log" aria-label={state}>{text}</p>
}

function Chat({ model = null }: { model?: SelectedModel | null }) {
  runtime = useChatRuntime({ threadId: "t1", assistantId: "a1", model, onRunError, onLoadError })
  return <AssistantRuntimeProvider runtime={runtime}><Transcript /></AssistantRuntimeProvider>
}

const log = () => screen.getByRole("log")
const idle = () => waitFor(() => expect(log()).toHaveAccessibleName("idle"))
const send = (text: string) => act(async () => runtime.thread.append(text))

afterEach(() => vi.restoreAllMocks())
beforeEach(() => {
  resetFakeClient()
  onRunError.mockReset()
  onLoadError.mockReset()
})

describe("useChatRuntime", () => {
  it("opens the route's conversation and continues it", async () => {
    const history = [human("h1", "Hi"), ai("a1", "Hello")]
    storedConversation(history)
    render(<StrictMode><Chat /></StrictMode>)
    await waitFor(() => expect(log()).toHaveTextContent("user: Hi | assistant: Hello"))
    expect(fakeClient.threads.getState.mock.calls[0]![0]).toBe("t1")

    nextReply("Fine", history)
    await send("How are you?")
    await waitFor(() =>
      expect(log()).toHaveTextContent("user: Hi | assistant: Hello | user: How are you? | assistant: Fine"),
    )
    expect(fakeClient.runs.stream.mock.calls[0]!.slice(0, 2)).toEqual(["t1", "a1"])
    // Only the new message is sent: the server has the rest.
    expect(sentRuns()[0]!.input!.messages).toHaveLength(1)
  })

  it("sends the model selected when the run starts", async () => {
    const view = render(<Chat model={{ id: "fake:one", baseUrl: null }} />)
    await idle()
    view.rerender(<Chat model={{ id: "fake:two", baseUrl: "http://two" }} />)
    nextReply("ok")
    await send("hi")
    await waitFor(() => expect(sentRuns()).toHaveLength(1))
    expect(sentRuns()[0]!.config).toEqual({
      configurable: { model: "fake:two", model_base_url: "http://two" },
    })
  })

  it("cancels the run on the server when stopped, and reports no error", async () => {
    render(<Chat />)
    await idle()
    nextRun(({ input }) => [{ event: "values", data: { messages: [...input!.messages, ai("a", "Once upon")] } }], { hang: true })
    await send("Tell me a story")
    await waitFor(() => expect(log()).toHaveTextContent("Once upon"))
    await act(async () => runtime.thread.cancelRun())
    await idle()
    expect(fakeClient.runs.cancel).toHaveBeenCalledWith("t1", "run-1")
    expect(log()).toHaveTextContent("Once upon")
    expect(onRunError).not.toHaveBeenCalled()
  })

  it("reports a run that fails and one that is refused", async () => {
    render(<Chat />)
    await idle()
    const failure = { error: "MissingCredentialError", message: "MissingCredentialError: execution failed" }
    nextRun([{ event: "error", data: failure }])
    await send("one")
    await waitFor(() => expect(onRunError).toHaveBeenCalledExactlyOnceWith(failure, null))

    await idle()
    fakeClient.runs.stream.mockImplementationOnce(async function* () {
      throw new Error("HTTP 500")
    })
    vi.spyOn(console, "error").mockImplementation(() => {}) // logged by assistant-ui
    await send("two")
    await waitFor(() => expect(onRunError).toHaveBeenCalledTimes(2))
    await idle()
  })

  it("reports a conversation that cannot be loaded", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    fakeClient.threads.getState.mockRejectedValue(new Error("HTTP 500"))
    render(<Chat />)
    await waitFor(() => expect(onLoadError).toHaveBeenCalledOnce())
  })

  it("regenerates an answer from the checkpoint before it", async () => {
    const question = human("h1", "Hi")
    storedConversation([question, ai("a1", "Hello")])
    fakeClient.threads.getHistory.mockResolvedValue([
      { values: { messages: [question, ai("a1", "Hello")] }, checkpoint: { checkpoint_id: "c3" } },
      { values: { messages: [question] }, checkpoint: { checkpoint_id: "c2" } },
      { values: {}, checkpoint: { checkpoint_id: "c1" } },
    ])
    render(<Chat />)
    await waitFor(() => expect(log()).toHaveTextContent("assistant: Hello"))
    nextRun([{ event: "values", data: { messages: [question, ai("a2", "Hey")] } }])
    await act(async () => runtime.thread.getMessageByIndex(1).reload())
    await waitFor(() => expect(log()).toHaveTextContent(/^user: Hi \| assistant: Hey$/))
    expect(sentRuns()[0]).toMatchObject({ input: null, checkpointId: "c2" })
  })

  it("edits the first message from the empty start of the conversation", async () => {
    const question = human("h1", "Hi")
    storedConversation([question, ai("a1", "Hello")])
    fakeClient.threads.getHistory.mockResolvedValue([
      { values: { messages: [question] }, checkpoint: { checkpoint_id: "c2" } },
      { values: {}, checkpoint: { checkpoint_id: "c1" } },
    ])
    render(<Chat />)
    await waitFor(() => expect(log()).toHaveTextContent("assistant: Hello"))
    nextReply("Olá")
    await act(async () => {
      const { composer } = runtime.thread.getMessageByIndex(0)
      composer.beginEdit()
      composer.setText("Oi")
      composer.send()
    })
    await waitFor(() => expect(log()).toHaveTextContent(/^user: Oi \| assistant: Olá$/))
    expect(sentRuns()[0]).toMatchObject({ checkpointId: "c1", input: { messages: [{ content: "Oi" }] } })
  })
})

describe("findCheckpoint", () => {
  const state = (id: string, messages: unknown[]) => ({ values: { messages }, checkpoint: { checkpoint_id: id } })

  it("looks through every page of the history", async () => {
    const long = [human("h1", "Hi"), ai("a1", "Hello")]
    fakeClient.threads.getHistory
      .mockResolvedValueOnce(Array.from({ length: 100 }, (_, i) => state(`new-${i}`, long)))
      .mockResolvedValueOnce([state("old", long.slice(0, 1))])
    expect(await findCheckpoint("t1", [human("h1", "Hi")])).toBe("old")
    expect(fakeClient.threads.getHistory.mock.calls[1]![1]).toMatchObject({ before: "new-99" })
  })

  it("fails instead of letting the server append to the end", async () => {
    fakeClient.threads.getHistory.mockResolvedValue([state("c1", [])])
    await expect(findCheckpoint("t1", [human("gone", "?")])).rejects.toThrow("CheckpointNotFound")
  })
})
