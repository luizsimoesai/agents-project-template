import { useEffect, useRef, useState } from "react"
import { AssistantRuntimeProvider, useAui, useAuiState } from "@assistant-ui/react"
import { useNavigate } from "react-router"
import { toast } from "sonner"
import { describeRunError } from "@/lib/run-errors"
import { useThread, useUpdateThreadModel, useUpdateThreadName } from "@/lib/hooks/useThreads"
import { useModels } from "@/lib/hooks/useModels"
import { useAuthStore } from "@/lib/store/auth"
import type { AssistantRead } from "@/lib/types"
import { Composer } from "./Composer"
import { hasNoModels } from "./ComposerFrame"
import type { SelectedModel } from "./conversation"
import { InterruptCard } from "./InterruptCard"
import { Thread } from "./Thread"
import { useChatRuntime } from "./useChatRuntime"

interface ChatViewProps {
  threadId: string
  assistant: AssistantRead
  initialMessage?: string
  initialModel?: string
  initialModelBaseUrl?: string
}

/** The model for the next run: the user's choice, else what the thread stored, else the URL. */
function useThreadModel(threadId: string, initial: SelectedModel | null) {
  const { data: thread } = useThread(threadId)
  const { data: models } = useModels()
  const updateThreadModel = useUpdateThreadModel()
  const [chosen, setChosen] = useState<SelectedModel | null>(null)

  const { thread_model, thread_model_base_url } = (thread?.metadata ?? {}) as {
    thread_model?: string
    thread_model_base_url?: string | null
  }
  const stored = thread_model ? { id: thread_model, baseUrl: thread_model_base_url ?? null } : null
  const model = chosen ?? stored ?? initial

  function change(modelId: string) {
    const next = { id: modelId, baseUrl: models?.find((m) => m.model_id === modelId)?.base_url ?? null }
    setChosen(next)
    updateThreadModel.mutate(
      { id: threadId, modelId, baseUrl: next.baseUrl },
      {
        onError: (err) => {
          setChosen(model)
          toast.error(err instanceof Error ? err.message : "Failed to persist model")
        },
      },
    )
  }

  return { model, models, change }
}

/** Sends `?msg=` once the conversation is open, and takes it out of the URL. */
function SendInitialMessage({ threadId, message }: { threadId: string; message: string }) {
  const aui = useAui()
  const navigate = useNavigate()
  const sent = useRef(false)
  const isReady = useAuiState((s) => s.threadListItem.externalId === threadId && !s.thread.isLoading)

  useEffect(() => {
    if (!isReady || sent.current) return
    sent.current = true
    aui.thread().append(message)
    navigate(window.location.pathname, { replace: true, preventScrollReset: true })
  }, [isReady, aui, message, navigate])

  return null
}

/** Names a conversation after its first message, unless it already has a name. */
function NameThread({ threadId }: { threadId: string }) {
  const { data: thread } = useThread(threadId)
  const { mutate } = useUpdateThreadName()
  const named = useRef(false)
  const name = useAuiState((s) => {
    const answered = !s.thread.isRunning && s.thread.messages.some((m) => m.role === "assistant")
    const first = answered ? s.thread.messages.find((m) => m.role === "user") : undefined
    const text = first?.content.map((part) => (part.type === "text" ? part.text : "")).join("")
    return text?.slice(0, 50).trim() ?? ""
  })
  const isUnnamed = !!thread && !thread.metadata?.thread_name

  useEffect(() => {
    if (!isUnnamed || !name || named.current) return
    named.current = true
    mutate({ id: threadId, name })
  }, [isUnnamed, name, mutate, threadId])

  return null
}

export function ChatView({
  threadId,
  assistant,
  initialMessage,
  initialModel,
  initialModelBaseUrl,
}: ChatViewProps) {
  const { model, models, change } = useThreadModel(
    threadId,
    initialModel ? { id: initialModel, baseUrl: initialModelBaseUrl ?? null } : null,
  )
  // Last failed run, shown above the input until the next one starts
  // (a toast alone disappears before people look).
  const [runError, setRunError] = useState<string | null>(null)

  function showError(message: string) {
    setRunError(message)
    toast.error(message)
  }

  const runtime = useChatRuntime({
    threadId,
    assistantId: assistant.assistant_id,
    model,
    isSendDisabled: hasNoModels(models),
    onRunStart: () => setRunError(null),
    onRunError: (error, usedModel) => {
      // Signed out while it ran: the login page is already opening.
      if (!useAuthStore.getState().accessToken) return
      const modelId = usedModel?.id ?? assistant.context?.model
      showError(describeRunError(error, models?.find((m) => m.model_id === modelId), models))
    },
    onLoadError: () => showError("This conversation could not be loaded. Reload the page to try again."),
  })

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {initialMessage && <SendInitialMessage threadId={threadId} message={initialMessage} />}
      <NameThread threadId={threadId} />
      <Thread>
        <InterruptCard />
        {runError && (
          <p role="alert" className="mx-auto w-full max-w-3xl px-4 pb-2 text-sm text-destructive">
            {runError}
          </p>
        )}
        <Composer models={models} selectedModelId={model?.id ?? ""} onModelChange={change} />
      </Thread>
    </AssistantRuntimeProvider>
  )
}
