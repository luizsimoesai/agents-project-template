import { createServer, type IncomingMessage, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { expect, request, test, type APIRequestContext } from "@playwright/test"
import { query, resetDatabase } from "./support/db"

/**
 * The model calls deep_agent makes on its own (a delegated task, the summary of
 * a long conversation), on the real server. The API process has no provider key
 * in its environment, so they only work with the key saved in Admin → Providers
 * and the model picked in the conversation.
 */
const API = "http://127.0.0.1:2126"
const PASSWORD = "correct-horse-battery"
const SAVED_KEY = "sk-saved-in-the-panel-0001"
const SUBTASK = "Look this up for me"
const DELEGATE = "Please delegate"
const SUMMARY = "SUMMARY-OF-THE-OLD-MESSAGES"
const CHARS_PER_TOKEN = 4

interface Call {
  key?: string
  model: string
  last: string
  /** Size of the whole request, estimated. */
  tokens: number
}

interface ChatRequest {
  model: string
  stream?: boolean
  messages: { role: string; content: string | { text?: string }[] }[]
}

async function readBody(req: IncomingMessage): Promise<string> {
  let body = ""
  for await (const chunk of req) body += chunk
  return body
}

/** An OpenAI-compatible provider: delegates or summarizes when asked to, else answers. */
async function startProvider(): Promise<{ server: Server; url: string; calls: Call[] }> {
  const calls: Call[] = []
  const server = createServer(async (req, res) => {
    const body = await readBody(req)
    const { model, stream, messages } = JSON.parse(body) as ChatRequest
    const { role, content } = messages[messages.length - 1]
    const last = typeof content === "string" ? content : content.map((part) => part.text ?? "").join("")
    calls.push({ key: req.headers.authorization, model, last, tokens: body.length / CHARS_PER_TOKEN })

    const args = JSON.stringify({ description: SUBTASK, subagent_type: "general-purpose" })
    const delegate = { tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "task", arguments: args } }] }
    let message: { content: string } | typeof delegate = { content: "answer" }
    if (role === "tool") message = { content: `Main: ${last}` }
    else if (last === SUBTASK) message = { content: "subagent answer" }
    else if (last === DELEGATE) message = delegate
    else if (/summar/i.test(last)) message = { content: SUMMARY }
    const finish_reason = "tool_calls" in message ? "tool_calls" : "stop"
    const base = { id: "c1", created: 0, model }
    if (!stream) {
      res.setHeader("content-type", "application/json")
      const choice = { index: 0, message: { role: "assistant", content: null, ...message }, finish_reason }
      res.end(JSON.stringify({ ...base, object: "chat.completion", choices: [choice] }))
      return
    }
    res.setHeader("content-type", "text/event-stream")
    for (const choice of [
      { index: 0, delta: { role: "assistant", ...message }, finish_reason: null },
      { index: 0, delta: {}, finish_reason },
    ]) {
      res.write(`data: ${JSON.stringify({ ...base, object: "chat.completion.chunk", choices: [choice] })}\n\n`)
    }
    res.end("data: [DONE]\n\n")
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, calls }
}

/** An admin with a key saved in the panel, the two models, and a conversation. */
async function startConversation(model: string, providerUrl: string) {
  resetDatabase()
  const guest = await request.newContext({ baseURL: API })
  const email = "admin@example.com"
  await guest.post("/api/v1/auth/register", { data: { name: "Ada", email, password: PASSWORD } })
  const { access_token } = await (await guest.post("/api/v1/auth/login", { data: { email, password: PASSWORD } })).json()
  await guest.dispose()
  const api: APIRequestContext = await request.newContext({
    baseURL: API,
    extraHTTPHeaders: { Authorization: `Bearer ${access_token}` },
  })
  const saved = await api.put("/api/v1/providers/openai", {
    data: { api_key: SAVED_KEY, current_password: PASSWORD },
  })
  expect(saved.status(), await saved.text()).toBe(200)
  expect(await saved.json()).toMatchObject({ source: "db" })
  query(`INSERT INTO llm_models (display_name, model_id, provider, base_url, is_active, is_default)
         VALUES ('Default', 'fake:echo', 'fake', NULL, true, true),
                ('Selected', 'openai:${model}', 'openai', '${providerUrl}', true, false)`)
  const assistant = await api.post("/assistants", {
    data: { graph_id: "deep_agent", name: "Planner", context: { model: "fake:echo", client_id: "c1" } },
  })
  const { assistant_id } = await assistant.json()
  const { thread_id } = await (await api.post("/threads", { data: {} })).json()
  return { api, assistant_id, thread_id }
}

test("a delegated task uses the conversation's model and the key saved in the panel", async () => {
  const provider = await startProvider()
  const decoy = await startProvider()
  const { api, assistant_id, thread_id } = await startConversation("selected-model", provider.url)
  try {
    const run = await api.post(`/threads/${thread_id}/runs/wait`, {
      data: {
        assistant_id,
        input: { messages: [{ role: "human", content: DELEGATE }] },
        // What the chat's model picker sends.
        config: { configurable: { model: "openai:selected-model", model_base_url: decoy.url } },
      },
    })
    expect(run.status(), await run.text()).toBe(200)

    const { messages } = (await run.json()) as { messages: { content: string }[] }
    expect(messages[messages.length - 1].content).toBe("Main: subagent answer")
    expect(provider.calls.map((call) => call.last)).toEqual([DELEGATE, SUBTASK, "subagent answer"])
    for (const call of provider.calls) expect(call).toMatchObject({ key: `Bearer ${SAVED_KEY}`, model: "selected-model" })
    expect(decoy.calls).toEqual([])
  } finally {
    await api.dispose()
    provider.server.close()
    decoy.server.close()
  }
})

test("a long conversation is summarized by its own model, before that model's limit", async () => {
  // LangChain knows this model's window; DeepAgents' default would wait for 850,000 tokens.
  const WINDOW = 128_000
  const provider = await startProvider()
  const { api, assistant_id, thread_id } = await startConversation("gpt-4o-mini", provider.url)
  try {
    const turns = Array.from({ length: 12 }, (_, i) => [
      { role: "human", content: `${i} ${"word ".repeat(8_000)}` },
      { role: "ai", content: "ok" },
    ]).flat()
    const run = await api.post(`/threads/${thread_id}/runs/stream`, {
      data: {
        assistant_id,
        input: { messages: [...turns, { role: "human", content: "And now?" }] },
        stream_mode: ["messages-tuple"],
        config: { configurable: { model: "openai:gpt-4o-mini" } },
      },
    })
    const stream = await run.text()
    expect(run.status(), stream.slice(0, 500)).toBe(200)

    expect(provider.calls).toHaveLength(2)
    for (const call of provider.calls) {
      expect(call).toMatchObject({ key: `Bearer ${SAVED_KEY}`, model: "gpt-4o-mini" })
      expect(call.tokens).toBeLessThan(WINDOW)
    }
    const [summary, answer] = provider.calls
    expect(summary.last).toMatch(/summar/i)
    expect(answer.last).toBe("And now?")
    expect(answer.tokens).toBeLessThan(summary.tokens / 2)

    // The chat gets the answer, not the summary, and keeps every message.
    expect(stream).toContain("answer")
    expect(stream).not.toContain(SUMMARY)
    const state = (await (await api.get(`/threads/${thread_id}/state`)).json()) as { values: { messages: unknown[] } }
    expect(state.values.messages).toHaveLength(turns.length + 2)
  } finally {
    await api.dispose()
    provider.server.close()
  }
})
