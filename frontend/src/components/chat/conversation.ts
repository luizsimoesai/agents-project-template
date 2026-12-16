import type {
  LangChainMessage,
  LangGraphInterruptState,
  LangGraphStreamCallback,
} from "@assistant-ui/react-langgraph"
import { langgraphClient as client } from "@/lib/api/langgraph"

/** How the chat talks to Aegra. The runtime in `useChatRuntime` calls these. */

export interface SelectedModel {
  id: string
  baseUrl: string | null
}

/** assistant-ui hands components only `additional_kwargs.metadata`; the model chip needs `model_id`. */
function exposeModel(message: LangChainMessage): LangChainMessage {
  if (message.type !== "ai") return message
  const { model_id, metadata, ...kwargs } = (message.additional_kwargs ?? {}) as Record<string, unknown>
  if (!model_id) return message
  return { ...message, additional_kwargs: { ...kwargs, metadata: { ...(metadata as object), model_id } } }
}

function exposeModels<T>(values: T): T {
  const messages = (values as StoredValues | null)?.messages
  return Array.isArray(messages) ? { ...values, messages: messages.map(exposeModel) } : values
}

interface StoredValues {
  messages?: LangChainMessage[]
}

export async function loadConversation(threadId: string, signal?: AbortSignal) {
  const state = await client.threads.getState<StoredValues>(threadId, undefined, { signal })
  return {
    messages: (state.values?.messages ?? []).map(exposeModel),
    interrupts: (state.tasks ?? []).flatMap((task) => task.interrupts ?? []) as LangGraphInterruptState[],
  }
}

const HISTORY_PAGE = 100

/**
 * The newest checkpoint holding exactly `messages`: where to branch off when a
 * message is edited or an answer regenerated. Never returns "not found" quietly,
 * because the server would then add the message to the end of the conversation.
 */
export async function findCheckpoint(threadId: string, messages: LangChainMessage[]): Promise<string> {
  const wanted = messages.map((m) => m.id).join()
  let before: string | undefined
  for (;;) {
    const page = await client.threads.getHistory<StoredValues>(threadId, {
      limit: HISTORY_PAGE,
      // Aegra also accepts the plain id the SDK does not type.
      ...(before && { before: before as never }),
    })
    for (const { values, checkpoint } of page) {
      const ids = (values?.messages ?? []).map((m) => m.id).join()
      if (ids === wanted && checkpoint.checkpoint_id) return checkpoint.checkpoint_id
    }
    before = page.at(-1)?.checkpoint.checkpoint_id ?? undefined
    if (page.length < HISTORY_PAGE || !before) {
      throw new Error("CheckpointNotFound: this point of the conversation is not stored")
    }
  }
}

interface RunOptions {
  threadId: string
  assistantId: string
  /** Read when the run starts, so a retry or approval uses the current choice. */
  getModel: () => SelectedModel | null
  onStart: (model: SelectedModel | null) => void
  /** Failures outside the stream's own "error" events, e.g. a refused request. */
  onFailure: (error: unknown) => void
  /** It failed before any event, so assistant-ui takes the sent message off the screen. */
  onRefused: (text: string) => void
}

export function createRunStream({
  threadId,
  assistantId,
  getModel,
  onStart,
  onFailure,
  onRefused,
}: RunOptions): LangGraphStreamCallback<LangChainMessage> {
  return async function* (messages, { abortSignal, command, checkpointId }) {
    const model = getModel()
    onStart(model)
    let runId: string | undefined
    let started = false
    // Closing the connection already cancels the run; asking for it as well
    // covers proxies that keep the connection to the server open.
    const cancelRun = () => {
      if (runId) client.runs.cancel(threadId, runId).catch(() => {})
    }
    abortSignal.addEventListener("abort", cancelRun, { once: true })
    try {
      const events = client.runs.stream(threadId, assistantId, {
        input: messages.length > 0 ? { messages } : null,
        // "updates" is what carries interrupts.
        streamMode: ["values", "messages-tuple", "updates"],
        signal: abortSignal,
        onDisconnect: "cancel",
        onRunCreated: (run) => {
          runId = run.run_id
        },
        ...(command && { command }),
        ...(checkpointId && { checkpointId }),
        ...(model && {
          config: { configurable: { model: model.id, model_base_url: model.baseUrl } },
        }),
      })
      for await (const event of events) {
        started = true
        if (event.event === "values") yield { ...event, data: exposeModels(event.data) }
        else if (event.event === "updates") {
          const nodes = Object.entries(event.data ?? {}).map(([node, update]) => [node, exposeModels(update)])
          yield { ...event, data: Object.fromEntries(nodes) }
        } else yield event
      }
    } catch (error) {
      if (!abortSignal.aborted) {
        onFailure(error)
        const sent = messages.at(-1)
        if (!started && sent?.type === "human" && typeof sent.content === "string") onRefused(sent.content)
      }
      throw error
    } finally {
      abortSignal.removeEventListener("abort", cancelRun)
    }
  }
}
