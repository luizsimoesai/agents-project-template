import { randomUUID } from "node:crypto"
import { expect, request, test, type APIRequestContext, type APIResponse } from "@playwright/test"
import { query, resetDatabase } from "./support/db"

/**
 * Per-user isolation of the LangGraph API, checked against the real server.
 *
 * Aegra owns these routes, so an upgrade can change what they enforce without
 * any change in this repository. Every probe is Bob acting on Alice's data.
 */
const API = "http://127.0.0.1:2126"
const PASSWORD = "correct-horse-battery"

interface Account {
  id: string
  api: APIRequestContext
}

async function signUp(name: string): Promise<Account> {
  const guest = await request.newContext({ baseURL: API })
  const email = `${name.toLowerCase()}@example.com`
  const created = await guest.post("/api/v1/auth/register", { data: { name, email, password: PASSWORD } })
  expect(created.status()).toBe(201)
  const login = await guest.post("/api/v1/auth/login", { data: { email, password: PASSWORD } })
  const { access_token } = await login.json()
  const api = await request.newContext({
    baseURL: API,
    extraHTTPHeaders: { Authorization: `Bearer ${access_token}` },
  })
  return { id: (await created.json()).id, api }
}

async function ok<T = Record<string, unknown>>(res: APIResponse): Promise<T> {
  expect(res.ok(), `${res.url()} → ${res.status()} ${await res.text()}`).toBeTruthy()
  return (await res.json()) as T
}

const SAY_HI = { messages: [{ role: "human", content: "Alice's private message" }] }

test.describe("isolation between users", () => {
  let alice: Account
  let bob: Account
  let assistant: string
  let thread: string
  let run: string
  let checkpoint: string
  let bobAssistant: string

  async function newAssistant(who: Account, name: string): Promise<string> {
    const created = await ok(
      await who.api.post("/assistants", {
        data: { graph_id: "basic_agent", name, context: { model: "fake:echo", client_id: randomUUID() } },
      }),
    )
    return created.assistant_id as string
  }

  test.beforeAll(async () => {
    resetDatabase()
    alice = await signUp("Alice")
    bob = await signUp("Bob")
    // "fake:echo" must be in the catalogue to be usable.
    query(`INSERT INTO llm_models (display_name, model_id, provider, is_active, is_default)
           VALUES ('Fake Echo', 'fake:echo', 'fake', true, true)`)
    assistant = await newAssistant(alice, "Alice's assistant")
    bobAssistant = await newAssistant(bob, "Bob's assistant")
    thread = (await ok(await alice.api.post("/threads", { data: { metadata: { thread_name: "private" } } })))
      .thread_id as string
    const created = await ok(
      await alice.api.post(`/threads/${thread}/runs`, { data: { assistant_id: assistant, input: SAY_HI } }),
    )
    run = created.run_id as string
    await alice.api.get(`/threads/${thread}/runs/${run}/join`)
    const state = await ok<{ checkpoint: { checkpoint_id: string } }>(await alice.api.get(`/threads/${thread}/state`))
    checkpoint = state.checkpoint.checkpoint_id
  })

  test.afterAll(async () => {
    await alice?.api.dispose()
    await bob?.api.dispose()
  })

  test("requests without a valid token are refused", async () => {
    const guest = await request.newContext({ baseURL: API })
    for (const [method, path] of [
      ["POST", "/threads"],
      ["POST", "/threads/search"],
      ["GET", `/threads/${thread}`],
      ["GET", `/threads/${thread}/state`],
      ["POST", "/assistants"],
      ["POST", "/assistants/search"],
      ["POST", `/threads/${thread}/runs`],
      ["POST", "/runs/stream"],
      ["POST", "/runs/crons/search"],
      ["POST", "/store/items/search"],
    ]) {
      const bare = await guest.fetch(path, { method, data: method === "GET" ? undefined : {} })
      expect.soft(bare.status(), `${method} ${path} without a token`).toBe(401)
      const forged = await guest.fetch(path, {
        method,
        data: method === "GET" ? undefined : {},
        headers: { Authorization: "Bearer not-a-token" },
      })
      expect.soft(forged.status(), `${method} ${path} with a bad token`).toBe(401)
    }
    await guest.dispose()
  })

  test("the owner can use their own thread", async () => {
    const state = await ok<{ values: { messages: { content: string }[] } }>(
      await alice.api.get(`/threads/${thread}/state`),
    )
    expect(state.values.messages.map((m) => m.content)).toEqual([
      "Alice's private message",
      "Hello from the fake model.",
    ])
  })

  test("another user's thread cannot be read, changed or deleted", async () => {
    const t = `/threads/${thread}`
    const probes: [string, string, unknown?][] = [
      ["GET", t],
      ["PATCH", t, { metadata: { thread_name: "hacked" } }],
      ["PATCH", t, { metadata: { owner: bob.id } }],
      ["GET", `${t}/state`],
      ["POST", `${t}/state`, { values: { messages: [] } }],
      ["GET", `${t}/history`],
      ["POST", `${t}/history`, { limit: 10 }],
      ["GET", `${t}/runs/${run}`],
      ["PATCH", `${t}/runs/${run}`, { run_id: run, status: "interrupted" }],
      ["GET", `${t}/runs/${run}/join`],
      ["GET", `${t}/runs/${run}/stream`],
      ["POST", `${t}/runs/${run}/cancel`],
      ["DELETE", `${t}/runs/${run}`],
      ["POST", `${t}/runs`, { assistant_id: bobAssistant, input: SAY_HI }],
      ["POST", `${t}/runs/wait`, { assistant_id: bobAssistant, input: SAY_HI }],
      ["POST", `${t}/runs/stream`, { assistant_id: bobAssistant, input: SAY_HI }],
      ["POST", `${t}/runs/crons`, { assistant_id: bobAssistant, schedule: "0 0 1 1 *", input: SAY_HI }],
      ["GET", `${t}/state/${checkpoint}`],
      ["POST", `${t}/state/checkpoint`, { checkpoint: { checkpoint_id: checkpoint } }],
      ["POST", "/runs/cancel", { thread_id: thread, run_ids: [run] }],
      ["POST", `${t}/stream/events`, { channels: ["values", "messages"] }],
      ["POST", `${t}/commands`, { id: 1, method: "run.start", params: { assistant_id: bobAssistant, input: SAY_HI } }],
      ["DELETE", t],
    ]
    for (const [method, path, data] of probes) {
      const res = await bob.api.fetch(path, { method, data })
      const body = await res.text()
      expect.soft([403, 404], `${method} ${path} → ${res.status()} ${body.slice(0, 200)}`).toContain(res.status())
      expect.soft(body, `${method} ${path} leaks the conversation`).not.toContain("private message")
    }
    const runs = await bob.api.get(`${t}/runs`)
    if (runs.ok()) expect.soft(await runs.json(), "lists another user's runs").toEqual([])

    for (const strategy of ["delete", "keep_latest"]) {
      const res = await bob.api.post("/threads/prune", { data: { thread_ids: [thread], strategy } })
      expect.soft((await res.json()).pruned_count, `prune with ${strategy}`).toBe(0)
    }

    const after = await ok<{ metadata: Record<string, unknown> }>(await alice.api.get(t))
    expect(after.metadata.thread_name).toBe("private")
    expect(after.metadata.owner).toBe(alice.id)
  })

  test("another user's assistant cannot be read, changed, used or deleted", async () => {
    const a = `/assistants/${assistant}`
    const probes: [string, string, unknown?][] = [
      ["GET", a],
      ["PATCH", a, { name: "hacked" }],
      ["POST", `${a}/versions`, {}],
      ["GET", `${a}/schemas`],
      ["GET", `${a}/graph`],
      ["POST", `${a}/latest`, { version: 1 }],
      ["GET", `${a}/subgraphs`],
      ["DELETE", a],
      ["POST", "/runs/wait", { assistant_id: assistant, input: SAY_HI }],
      ["POST", "/runs/stream", { assistant_id: assistant, input: SAY_HI }],
      ["POST", "/runs", { assistant_id: assistant, input: SAY_HI }],
      ["POST", "/runs/crons", { assistant_id: assistant, schedule: "0 0 1 1 *", input: SAY_HI }],
    ]
    for (const [method, path, data] of probes) {
      const res = await bob.api.fetch(path, { method, data })
      const body = await res.text()
      expect.soft([403, 404], `${method} ${path} → ${res.status()} ${body.slice(0, 200)}`).toContain(res.status())
    }
    const mine = await ok(await bob.api.post("/threads", { data: {} }))
    const res = await bob.api.post(`/threads/${mine.thread_id}/runs`, {
      data: { assistant_id: assistant, input: SAY_HI },
    })
    expect.soft([403, 404], `run with another user's assistant → ${res.status()}`).toContain(res.status())
    expect((await ok(await alice.api.get(a))).name).toBe("Alice's assistant")
  })

  test("searches and lists only return the caller's rows", async () => {
    const threads = await ok<{ thread_id: string }[]>(await bob.api.post("/threads/search", { data: { limit: 100 } }))
    expect.soft(threads.map((t) => t.thread_id)).not.toContain(thread)
    const forged = await ok<{ thread_id: string }[]>(
      await bob.api.post("/threads/search", { data: { metadata: { owner: alice.id }, limit: 100 } }),
    )
    expect.soft(forged.map((t) => t.thread_id), "owner forged in the search").not.toContain(thread)
    const assistants = await ok<{ assistant_id: string }[]>(
      await bob.api.post("/assistants/search", { data: { limit: 100 } }),
    )
    expect.soft(assistants.map((a) => a.assistant_id)).not.toContain(assistant)
    const { assistants: listed } = await ok<{ assistants: { assistant_id: string }[] }>(
      await bob.api.get("/assistants"),
    )
    expect.soft(listed.map((a) => a.assistant_id)).not.toContain(assistant)
  })

  test("a forged owner does not plant rows in another account", async () => {
    const planted = await ok(await bob.api.post("/threads", { data: { metadata: { owner: alice.id } } }))
    await bob.api.patch(`/threads/${planted.thread_id}`, { data: { metadata: { owner: alice.id } } })
    const seen = await ok<{ thread_id: string }[]>(await alice.api.post("/threads/search", { data: { limit: 100 } }))
    expect.soft(seen.map((t) => t.thread_id)).not.toContain(planted.thread_id)
    expect.soft(query(`SELECT metadata_json->>'owner' FROM thread WHERE thread_id = '${planted.thread_id}'`)).toBe(
      bob.id,
    )
    const fake = await ok(
      await bob.api.post("/assistants", {
        data: { graph_id: "basic_agent", name: "planted", metadata: { owner: alice.id }, context: { client_id: randomUUID() } },
      }),
    )
    await bob.api.patch(`/assistants/${fake.assistant_id}`, { data: { metadata: { owner: alice.id } } })
    expect.soft((await alice.api.get(`/assistants/${fake.assistant_id}`)).status()).toBe(404)
  })

  // Not a tenant boundary, but the same risk: server features nobody uses here
  // that would let any signed-in user make the server call a URL (webhooks) or
  // reach the agents by another door (MCP, on by default from Aegra 0.14).
  test("webhooks and the MCP endpoint are off", async () => {
    const run = await bob.api.post(`/threads/${randomUUID()}/runs`, {
      data: { assistant_id: bobAssistant, input: SAY_HI, webhook: "https://example.com/hook", if_not_exists: "create" },
    })
    expect(run.status()).toBe(422)
    expect(await run.text()).toContain("Webhooks are disabled")
    for (const method of ["GET", "POST"]) {
      expect((await bob.api.fetch("/mcp", { method })).status(), `${method} /mcp`).toBe(404)
    }
  })

  test("the key-value store and cron jobs are private", async () => {
    const put = await alice.api.put("/store/items", {
      data: { namespace: ["notes"], key: "secret", value: { text: "Alice's note" } },
    })
    expect(put.status()).toBe(204)
    for (const namespace of ["notes", `users.${alice.id}.notes`]) {
      const res = await bob.api.get(`/store/items?key=secret&namespace=${namespace}`)
      expect.soft(await res.text(), `store item in ${namespace}`).not.toContain("Alice's note")
    }
    for (const namespace_prefix of [[], ["notes"], ["users", alice.id]]) {
      const res = await bob.api.post("/store/items/search", { data: { namespace_prefix } })
      expect.soft(await res.text(), `store search in ${namespace_prefix}`).not.toContain("Alice's note")
    }

    const cron = await ok(
      await alice.api.post("/runs/crons", {
        data: { assistant_id: assistant, schedule: "0 0 1 1 *", input: SAY_HI, enabled: false },
      }),
    )
    const found = await ok<unknown[]>(await bob.api.post("/runs/crons/search", { data: {} }))
    expect.soft(found).toEqual([])
    for (const method of ["PATCH", "DELETE"]) {
      const res = await bob.api.fetch(`/runs/crons/${cron.cron_id}`, { method, data: method === "PATCH" ? { enabled: true } : undefined })
      expect.soft([403, 404], `${method} cron → ${res.status()}`).toContain(res.status())
    }
  })
})
