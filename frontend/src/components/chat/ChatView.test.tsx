import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createMemoryRouter, RouterProvider } from "react-router"
import { ai, fakeClient, human, nextReply, nextRun, resetFakeClient, sentRuns, storedConversation } from "./chat-test-utils"
import { ChatView } from "./ChatView"
import type { AssistantRead, ModelRead, ThreadRead } from "@/lib/types"

const { toastErrorMock, updateMetadataMock, fetchThreadsMock, useModelsMock } = vi.hoisted(() => ({
  toastErrorMock: vi.fn(),
  updateMetadataMock: vi.fn(),
  fetchThreadsMock: vi.fn(),
  useModelsMock: vi.fn(),
}))
vi.mock("sonner", () => ({ toast: { error: toastErrorMock } }))
vi.mock("@/lib/api/langgraph", async () => ({
  langgraphClient: (await import("./chat-test-utils")).fakeClient,
}))
vi.mock("@/lib/api/threads", () => ({
  fetchThreads: fetchThreadsMock,
  updateThreadMetadata: updateMetadataMock,
  deleteThread: vi.fn(),
  createThread: vi.fn(),
}))
vi.mock("@/lib/hooks/useModels", () => ({ useModels: useModelsMock }))
vi.mock("@/lib/store/auth", () => ({ useAuthStore: { getState: () => ({ accessToken: "token" }) } }))

const models: ModelRead[] = [
  {
    id: "1", display_name: "Sonnet 5.5", model_id: "anthropic:claude-sonnet-5-5",
    provider: "anthropic", description: null, base_url: null,
    is_active: true, is_default: true,
    created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "2", display_name: "Llama 3", model_id: "ollama/llama3:8b",
    provider: "ollama", description: null, base_url: "http://localhost:11434",
    is_active: true, is_default: false,
    created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  },
]

const assistant: AssistantRead = {
  assistant_id: "a1", name: "A", description: null, graph_id: "basic_agent",
  config: {}, context: {}, metadata: {}, version: 1,
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
}

function storedThread(metadata: Record<string, unknown>) {
  fetchThreadsMock.mockResolvedValue([
    {
      thread_id: "t1", status: "idle",
      metadata: { thread_assistant_id: "a1", ...metadata },
      created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
    } satisfies ThreadRead,
  ])
}

// Pointer-event bypass: portal elements carry pointer-events:none in jsdom.
const user = userEvent.setup({ pointerEventsCheck: 0 })

async function openChat(props: Partial<React.ComponentProps<typeof ChatView>> = {}, url = "/chat") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const element = <ChatView threadId="t1" assistant={assistant} {...props} />
  const router = createMemoryRouter([{ path: "*", element }], { initialEntries: [url] })
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>)
  await waitFor(() => expect(screen.queryByRole("status", { name: "Loading conversation" })).toBeNull())
  return router
}

const input = () => screen.getByPlaceholderText(/Message/i)
const send = (text: string) => user.type(input(), `${text}{Enter}`)
const failure = (type: string) => ({ event: "error", data: { error: type, message: `${type}: execution failed` } })

beforeEach(() => {
  resetFakeClient()
  for (const mock of [toastErrorMock, updateMetadataMock, fetchThreadsMock]) mock.mockReset()
  updateMetadataMock.mockResolvedValue({})
  useModelsMock.mockReturnValue({ data: models })
  storedThread({
    thread_name: "Named", thread_model: "anthropic:claude-sonnet-5-5", thread_model_base_url: null,
  })
})

describe("ChatView model switching", () => {
  const pickerShows = (id: string) =>
    waitFor(() => expect(screen.getByRole("combobox")).toHaveTextContent(id))

  it("switching model persists to thread metadata and uses it in the next run", async () => {
    await openChat()
    await pickerShows("anthropic:claude-sonnet-5-5")
    await user.click(screen.getByRole("combobox"))
    await user.click(screen.getByText("ollama/llama3:8b"))

    await waitFor(() =>
      expect(updateMetadataMock).toHaveBeenCalledWith("t1", {
        thread_model: "ollama/llama3:8b",
        thread_model_base_url: "http://localhost:11434",
      }),
    )

    nextReply("ok")
    await send("with llama")
    await screen.findByText("ok")
    expect(sentRuns()[0]).toMatchObject({
      input: { messages: [{ type: "human", content: "with llama" }] },
      config: { configurable: { model: "ollama/llama3:8b", model_base_url: "http://localhost:11434" } },
    })
  })

  it("reverts picker and shows toast when the PATCH fails", async () => {
    updateMetadataMock.mockRejectedValueOnce(new Error("network down"))
    await openChat()
    await pickerShows("anthropic:claude-sonnet-5-5")
    await user.click(screen.getByRole("combobox"))
    await user.click(screen.getByText("ollama/llama3:8b"))
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledWith("network down"))
    await pickerShows("anthropic:claude-sonnet-5-5")
  })

  it("locks the picker and offers Stop while an answer streams", async () => {
    await openChat()
    nextRun(({ input }) => [{ event: "values", data: { messages: [...input!.messages, ai("a", "Once upon")] } }], { hang: true })
    await send("story")
    await screen.findByText("Once upon")
    expect(screen.getByRole("combobox")).toBeDisabled()
    expect(screen.getByTestId("streaming-cursor")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Send message" })).toBeNull()

    await user.click(screen.getByRole("button", { name: "Stop" }))
    expect(await screen.findByRole("button", { name: "Send message" })).toBeInTheDocument()
    expect(fakeClient.runs.cancel).toHaveBeenCalledWith("t1", "run-1")
    expect(screen.getByRole("combobox")).toBeEnabled()
    expect(screen.queryByTestId("streaming-cursor")).toBeNull()
  })

  it("blocks sending when the catalogue is empty", async () => {
    useModelsMock.mockReturnValue({ data: [] })
    await openChat()
    expect(screen.getByText(/no model configured/i)).toBeInTheDocument()
    expect(screen.queryByRole("combobox")).toBeNull()
    await send("hello")
    expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled()
    expect(sentRuns()).toEqual([])
  })
})

describe("ChatView run errors", () => {
  it("names a shut down model and its replacement", async () => {
    const [sonnet, ...others] = models
    const retirement = { date: "2027-01-14", replacement: "new-model", source: "", shut_down: true }
    useModelsMock.mockReturnValue({ data: [{ ...sonnet!, retirement }, ...others] })
    await openChat()
    nextRun([failure("ModelShutDownError")])
    await send("hi")

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("anthropic:claude-sonnet-5-5 was shut down")
    expect(alert).toHaveTextContent("suggests new-model")
    expect(toastErrorMock).toHaveBeenCalledWith(alert.textContent)
  })

  it("shows a readable, persistent error and clears it on the next message", async () => {
    await openChat()
    nextRun([failure("MissingCredentialError")])
    await send("hi")
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /No API key is configured .* Admin → Providers/,
    )
    nextReply("better")
    await send("again")
    await screen.findByText("better")
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })
})

describe("ChatView refused runs", () => {
  it("gives the text back when the server refuses the run", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {}) // logged by assistant-ui
    await openChat()
    nextRun(() => {
      throw new Error("Service unavailable")
    })
    await send("A long question")
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not answer/)
    await waitFor(() => expect(input()).toHaveValue("A long question"))
    const conversation = screen.getByRole("region", { name: "Conversation" })
    expect(within(conversation).queryByText("A long question")).toBeNull()
  })
})

describe("ChatView agent tools", () => {
  const call = (name: string, args: object) => ({ id: `c-${name}`, name, args, type: "tool_call" })
  const result = (name: string, content: string) => ({
    id: `r-${name}`, type: "tool", name, tool_call_id: `c-${name}`, content, status: "success",
  })
  const email = call("send_email", { to: "ana@example.com" })
  const review = {
    id: "i1",
    value: {
      action_requests: [{ name: "send_email", args: email.args, description: "Send this email?" }],
      review_configs: [{ action_name: "send_email", allowed_decisions: ["approve", "reject"] }],
    },
  }

  it("shows write_todos as a checklist", async () => {
    const todos = [{ content: "Read", status: "completed" }, { content: "Write", status: "pending" }]
    storedConversation([
      human("h1", "Plan"), ai("a1", "", { tool_calls: [call("write_todos", { todos })] }),
      result("write_todos", "Updated todo list"), ai("a2", "Planned"),
    ])
    await openChat()
    const plan = await screen.findByRole("region", { name: "Plan" })
    expect(within(plan).getAllByRole("listitem").map((e) => e.textContent)).toEqual(["Done:Read", "To do:Write"])
  })

  it("shows a delegated task and keeps the subagent's answer in its card", async () => {
    storedConversation([
      human("h1", "Delegate"),
      ai("a1", "", { tool_calls: [call("task", { description: "Dig in", subagent_type: "general-purpose" })] }),
      result("task", "Found it"), ai("a2", "Done"),
    ])
    await openChat()
    const card = await screen.findByRole("region", { name: "Subagent general-purpose" })
    expect(card).toHaveTextContent("Dig in")
    expect(screen.getAllByText("Found it")).toHaveLength(1)
    expect(within(card).getByText("Found it")).not.toBeVisible()
  })

  it.each([
    ["Approve", "approve"],
    ["Reject", "reject"],
  ])("%s answers a tool's approval request, also after a reload", async (button, type) => {
    storedConversation([human("h1", "Mail"), ai("a1", "", { tool_calls: [email] })], [{ interrupts: [review] }])
    await openChat()
    const card = await screen.findByRole("region", { name: "Approval request: send_email" })
    expect(card).toHaveTextContent("Send this email?")
    expect(card).toHaveTextContent("ana@example.com")
    expect(screen.queryByRole("region", { name: "Approval request" })).toBeNull()
    nextReply("All set")
    await user.click(within(card).getByRole("button", { name: button }))
    await waitFor(() => expect(sentRuns()).toHaveLength(1))
    expect(sentRuns()[0]).toMatchObject({
      input: null,
      command: { resume: { decisions: [{ type }] } },
      config: { configurable: { model: "anthropic:claude-sonnet-5-5" } },
    })
  })

  it.each([
    ["Approve", true],
    ["Reject", false],
  ])("%s answers a graph's own interrupt()", async (button, answer) => {
    storedConversation([human("h1", "Go")], [{ interrupts: [{ id: "i9", value: { question: "Deploy now?" } }] }])
    await openChat()
    const card = await screen.findByRole("region", { name: "Approval request" })
    expect(card).toHaveTextContent("Deploy now?")
    nextReply("Ok")
    await user.click(within(card).getByRole("button", { name: button }))
    await waitFor(() => expect(sentRuns()[0]).toMatchObject({ command: { resume: { i9: answer } } }))
  })
})

describe("ChatView conversation", () => {
  it("sends ?msg= once, with ?model=, and cleans the URL", async () => {
    storedThread({ thread_name: "Named" })
    nextReply("Welcome")
    const router = await openChat(
      { initialMessage: "First!", initialModel: "ollama/llama3:8b", initialModelBaseUrl: "http://x" },
      "/chat?msg=First!",
    )
    await screen.findByText("Welcome")
    expect(sentRuns()).toHaveLength(1)
    expect(sentRuns()[0]!.config!.configurable).toEqual({ model: "ollama/llama3:8b", model_base_url: "http://x" })
    expect(router.state.location.search).toBe("")
  })

  it("names an unnamed conversation after its first message", async () => {
    storedThread({})
    await openChat()
    nextReply("Sure")
    await send("Plan my trip")
    await waitFor(() => expect(updateMetadataMock).toHaveBeenCalledWith("t1", { thread_name: "Plan my trip" }))
  })

  it("keeps the name a conversation already has", async () => {
    await openChat()
    nextReply("Sure")
    await send("Plan my trip")
    await screen.findByText("Sure")
    expect(updateMetadataMock).not.toHaveBeenCalled()
  })

  it("shows the stored messages with labels and the model chip of each answer", async () => {
    storedConversation([
      human("h1", "Hi"),
      ai("a1", "Hello", { additional_kwargs: { model_id: "openai:gpt-6-luna" } }),
    ])
    await openChat()
    expect(await screen.findByText("Hello")).toBeInTheDocument()
    expect(screen.getByText("you")).toBeInTheDocument()
    expect(screen.getByText("assistant")).toHaveClass("text-brand-text")
    expect(screen.getAllByTestId("model-chip").map((e) => e.textContent)).toEqual(["openai:gpt-6-luna"])
  })

  it("has no chip when the answer does not say its model", async () => {
    storedConversation([human("h1", "Hi"), ai("a1", "Hello")])
    await openChat()
    await screen.findByText("Hello")
    expect(screen.queryByTestId("model-chip")).toBeNull()
  })

  it("renders Markdown tables, and user text as it was typed", async () => {
    storedConversation([human("h1", "**not bold**"), ai("a1", "| a |\n|---|\n| **1** |")])
    await openChat()
    expect(await screen.findByRole("table")).toBeInTheDocument()
    expect(screen.getByText("1").tagName).toBe("STRONG")
    expect(screen.getByText("**not bold**")).toBeInTheDocument()
  })

  it("highlights code and copies it without the surrounding text", async () => {
    storedConversation([human("h1", "Code?"), ai("a1", "Here:\n\n```js\nconst x = 1\n```")])
    await openChat()
    const copyCode = await screen.findByRole("button", { name: "Copy code" })
    await waitFor(() => expect(document.querySelectorAll(".shiki-token").length).toBeGreaterThan(1), { timeout: 3000 })
    await user.click(copyCode)
    expect((await navigator.clipboard.readText()).trim()).toBe("const x = 1")
  })

  it("keeps reasoning collapsed, out of the copied answer, and hidden when empty", async () => {
    const reasoning = (text: string) => ({ type: "reasoning", summary: text ? [{ type: "summary_text", text }] : [] })
    storedConversation([
      human("h1", "Hi"), ai("a1", [reasoning("Think first"), { type: "text", text: "Hello" }]),
      human("h2", "And?"), ai("a2", [reasoning(""), { type: "text", text: "Bye" }]),
    ])
    await openChat()
    await screen.findByText("Bye")
    expect(screen.getAllByText("Reasoning")).toHaveLength(1)
    expect(screen.getByText("Think first")).not.toBeVisible()
    await user.click(screen.getAllByRole("button", { name: "Copy answer" })[0]!)
    expect(await navigator.clipboard.readText()).toBe("Hello")
  })

  it("shows a tool call with its arguments and, on click, its result", async () => {
    const call = (id: string, name: string) => ({ id, name, args: { a: 6, b: 7 }, type: "tool_call" })
    storedConversation([
      human("h1", "6x7?"),
      ai("a1", "", { tool_calls: [call("c1", "multiply"), call("c2", "divide")] }),
      { id: "r1", type: "tool", name: "multiply", tool_call_id: "c1", content: "42", status: "success" },
      { id: "r2", type: "tool", name: "divide", tool_call_id: "c2", content: "boom", status: "error" },
      ai("a2", "It is 42."),
    ])
    await openChat()
    const multiply = await screen.findByRole("button", { name: /Tool finished: multiply a: 6, b: 7/ })
    expect(screen.getByRole("button", { name: /Tool failed: divide/ })).toBeInTheDocument()
    expect(screen.queryByText("42")).toBeNull()
    await user.click(multiply)
    expect(within(multiply.parentElement!).getByText("42")).toBeInTheDocument()
  })

  it("edits a message and resends it from that point", async () => {
    storedConversation([human("h1", "Hi"), ai("a1", "Hello")])
    fakeClient.threads.getHistory.mockResolvedValue([{ values: {}, checkpoint: { checkpoint_id: "c0" } }])
    await openChat()
    await user.click(await screen.findByRole("button", { name: "Edit message" }))
    const editor = screen.getByRole("textbox", { name: "Edit message" })
    await user.clear(editor)
    nextReply("Olá")
    await user.type(editor, "Oi{Enter}")
    expect(await screen.findByText("Olá")).toBeInTheDocument()
    expect(screen.queryByText("Hello")).toBeNull()
    expect(sentRuns()[0]!.checkpointId).toBe("c0")
  })

  it("says why an answer can no longer be regenerated, and keeps it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {}) // logged by assistant-ui
    storedConversation([human("h1", "Hi"), ai("a1", "Hello")])
    fakeClient.threads.getHistory.mockResolvedValue([])
    await openChat()
    await user.click(await screen.findByRole("button", { name: "Regenerate answer" }))
    expect(await screen.findByRole("alert")).toHaveTextContent(/cannot be edited or regenerated/)
    expect(await screen.findByText("Hello")).toBeInTheDocument()
    expect(sentRuns()).toEqual([])
  })
})
