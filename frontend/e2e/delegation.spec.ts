import { createServer, type IncomingMessage, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { expect, request, test } from "@playwright/test"
import { query, resetDatabase } from "./support/db"

/**
 * deep_agent's `task` tool, on the real server: the API process has no provider
 * key in its environment, so the subagent only works if it uses the key saved
 * in Admin → Providers and the model picked in the conversation.
 */
const API = "http://127.0.0.1:2126"
const PASSWORD = "correct-horse-battery"
const SAVED_KEY = "sk-saved-in-the-panel-0001"
const SUBTASK = "Look this up for me"

interface Call {
  key?: string
  model: string
  last: string
}

interface ChatRequest {
  model: string
  stream?: boolean
  messages: { role: string; content: string | { text?: string }[] }[]
}

async function readJson(req: IncomingMessage): Promise<ChatRequest> {
  let body = ""
  for await (const chunk of req) body += chunk
  return JSON.parse(body)
}

/** An OpenAI-compatible provider that delegates once and then answers. */
async function startProvider(): Promise<{ server: Server; url: string; calls: Call[] }> {
  const calls: Call[] = []
  const server = createServer(async (req, res) => {
    const { model, stream, messages } = await readJson(req)
    const { role, content } = messages[messages.length - 1]
    const last = typeof content === "string" ? content : content.map((part) => part.text ?? "").join("")
    calls.push({ key: req.headers.authorization, model, last })

    const args = JSON.stringify({ description: SUBTASK, subagent_type: "general-purpose" })
    const delegate = { tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "task", arguments: args } }] }
    const message =
      role === "tool" ? { content: `Main: ${last}` } : last === SUBTASK ? { content: "subagent answer" } : delegate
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

test("a delegated task uses the conversation's model and the key saved in the panel", async () => {
  resetDatabase()
  const provider = await startProvider()
  const decoy = await startProvider()
  const guest = await request.newContext({ baseURL: API })
  const email = "admin@example.com"
  await guest.post("/api/v1/auth/register", { data: { name: "Ada", email, password: PASSWORD } })
  const { access_token } = await (await guest.post("/api/v1/auth/login", { data: { email, password: PASSWORD } })).json()
  const api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${access_token}` } })

  try {
    const saved = await api.put("/api/v1/providers/openai", {
      data: { api_key: SAVED_KEY, current_password: PASSWORD },
    })
    expect(saved.status(), await saved.text()).toBe(200)
    expect(await saved.json()).toMatchObject({ source: "db" })
    query(`INSERT INTO llm_models (display_name, model_id, provider, base_url, is_active, is_default)
           VALUES ('Default', 'fake:echo', 'fake', NULL, true, true),
                  ('Selected', 'openai:selected-model', 'openai', '${provider.url}', true, false)`)

    const assistant = await api.post("/assistants", {
      data: { graph_id: "deep_agent", name: "Planner", context: { model: "fake:echo", client_id: "c1" } },
    })
    const { assistant_id } = await assistant.json()
    const { thread_id } = await (await api.post("/threads", { data: {} })).json()
    const run = await api.post(`/threads/${thread_id}/runs/wait`, {
      data: {
        assistant_id,
        input: { messages: [{ role: "human", content: "Please delegate" }] },
        // What the chat's model picker sends.
        config: { configurable: { model: "openai:selected-model", model_base_url: decoy.url } },
      },
    })
    expect(run.status(), await run.text()).toBe(200)

    const { messages } = (await run.json()) as { messages: { content: string }[] }
    expect(messages[messages.length - 1].content).toBe("Main: subagent answer")
    const same = { key: `Bearer ${SAVED_KEY}`, model: "selected-model" }
    expect(provider.calls).toEqual([
      { ...same, last: "Please delegate" },
      { ...same, last: SUBTASK },
      { ...same, last: "subagent answer" },
    ])
    expect(decoy.calls).toEqual([])
  } finally {
    await api.dispose()
    await guest.dispose()
    provider.server.close()
    decoy.server.close()
  }
})
