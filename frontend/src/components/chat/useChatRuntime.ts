import { useEffect, useMemo, useRef } from "react"
import type { RemoteThreadListAdapter } from "@assistant-ui/react"
import { useLangGraphRuntime } from "@assistant-ui/react-langgraph"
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
  onRunError: (error: unknown) => void
  onLoadError: () => void
}

export function useChatRuntime({ threadId, assistantId, ...current }: ChatRuntimeOptions) {
  // Read while a run starts or fails, which can be many renders later.
  const latest = useRef(current)
  useEffect(() => {
    latest.current = current
  })

  const handlers = useMemo(() => {
    const onRunError = (error: unknown) => latest.current.onRunError(error)
    return {
      stream: createRunStream({
        threadId,
        assistantId,
        getModel: () => latest.current.model,
        onFailure: onRunError,
      }),
      load: async (id: string, config?: { signal: AbortSignal }) => {
        try {
          return await loadConversation(id, config?.signal)
        } catch (error) {
          if (!config?.signal.aborted) latest.current.onLoadError()
          throw error
        }
      },
      eventHandlers: { onError: onRunError },
    }
  }, [threadId, assistantId])

  return useLangGraphRuntime({
    ...handlers,
    threadId,
    unstable_threadListAdapter: routeThreads,
    unstable_allowCancellation: true,
    getCheckpointId: findCheckpoint,
  })
}
