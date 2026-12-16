import { useEffect, useMemo, useRef } from "react"
import type { AssistantRuntime, RemoteThreadListAdapter } from "@assistant-ui/react"
import { type LangChainMessage, useLangGraphRuntime } from "@assistant-ui/react-langgraph"
import { createRunStream, findCheckpoint, loadConversation, type SelectedModel } from "./conversation"

const notHere = async () => {
  throw new Error("The sidebar manages conversations")
}

/**
 * The route decides which thread is open and React Query owns the list, names
 * and deletion. This only tells assistant-ui that the route's thread exists.
 */
const routeThreads: RemoteThreadListAdapter = {
  list: async () => ({ threads: [] }),
  // A title keeps assistant-ui from asking for one.
  fetch: async (id) => ({ status: "regular", remoteId: id, externalId: id, title: id }),
  initialize: async (id) => ({ remoteId: id, externalId: id }),
  generateTitle: async () => new ReadableStream({ start: (c) => c.close() }),
  rename: notHere,
  archive: notHere,
  delete: notHere,
}

interface ChatRuntimeOptions {
  threadId: string
  assistantId: string
  model: SelectedModel | null
  /** Shown by the composer: nothing can be sent. */
  isSendDisabled?: boolean
  onRunStart?: () => void
  /** `model` is the one the failed run used. */
  onRunError: (error: unknown, model: SelectedModel | null) => void
  onLoadError: () => void
}

export function useChatRuntime({ threadId, assistantId, ...current }: ChatRuntimeOptions) {
  // Read while a run starts or fails, which can be many renders later.
  const latest = useRef(current)
  useEffect(() => {
    latest.current = current
  })

  const runtimeRef = useRef<AssistantRuntime>(null)

  const handlers = useMemo(() => {
    let model: SelectedModel | null = null
    const onRunError = (error: unknown) => latest.current.onRunError(error, model)
    return {
      stream: createRunStream({
        threadId,
        assistantId,
        getModel: () => latest.current.model,
        onStart: (used) => {
          model = used
          latest.current.onRunStart?.()
        },
        onFailure: onRunError,
        onRefused: (text) => {
          const composer = runtimeRef.current?.thread.composer
          // Not over something typed in the meantime.
          if (composer && !composer.getState().text) composer.setText(text)
        },
      }),
      load: async (id: string, config?: { signal: AbortSignal }) => {
        try {
          return await loadConversation(id, config?.signal)
        } catch (error) {
          if (!config?.signal.aborted) latest.current.onLoadError()
          throw error
        }
      },
      getCheckpointId: async (id: string, messages: LangChainMessage[]) => {
        try {
          return await findCheckpoint(id, messages)
        } catch (error) {
          onRunError(error)
          throw error
        }
      },
      eventHandlers: { onError: onRunError },
    }
  }, [threadId, assistantId])

  const runtime = useLangGraphRuntime({
    ...handlers,
    threadId,
    isSendDisabled: current.isSendDisabled,
    unstable_threadListAdapter: routeThreads,
    unstable_allowCancellation: true,
  })
  useEffect(() => {
    runtimeRef.current = runtime
  })
  return runtime
}
