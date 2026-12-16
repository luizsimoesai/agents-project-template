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

interface StoredValues {
  messages?: LangChainMessage[]
}

export async function loadConversation(threadId: string, signal?: AbortSignal) {
  const state = await client.threads.getState<StoredValues>(threadId, undefined, { signal })
  return {
    messages: state.values?.messages ?? [],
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
  /** Failures outside the stream's own "error" events, e.g. a refused request. */
  onFailure: (error: unknown) => void
}

export function createRunStream({
  threadId,
  assistantId,
  getModel,
  onFailure,
}: RunOptions): LangGraphStreamCallback<LangChainMessage> {
  return async function* (messages, { abortSignal, command, checkpointId }) {
    const model = getModel()
    let runId: string | undefined
    // Closing the connection already cancels the run; asking for it as well
    // covers proxies that keep the connection to the server open.
    const cancelRun = () => {
      if (runId) client.runs.cancel(threadId, runId).catch(() => {})
    }
    abortSignal.addEventListener("abort", cancelRun, { once: true })
    try {
      yield* client.runs.stream(threadId, assistantId, {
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
    } catch (error) {
      if (!abortSignal.aborted) onFailure(error)
      throw error
    } finally {
      abortSignal.removeEventListener("abort", cancelRun)
    }
  }
}
