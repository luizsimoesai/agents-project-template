import type { ReactNode } from "react"
import {
  ActionBarPrimitive,
  AuiIf,
  ComposerPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  type ToolCallMessagePartProps,
  useAuiState,
} from "@assistant-ui/react"
import { ArrowDown, Check, Copy, Pencil, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { COMPOSER_INPUT_CLASS } from "./ComposerFrame"
import { MarkdownText } from "./MarkdownText"
import { Reasoning } from "./Reasoning"
import { toolUIs } from "./tool-uis"
import { ToolApproval } from "./tool-uis/ToolApproval"
import { ToolFallback } from "./tool-uis/ToolFallback"

function Label({ children, assistant }: { children: ReactNode; assistant?: boolean }) {
  return (
    <div className="flex items-center gap-2 mb-2.5">
      <div className={cn("w-1.5 h-1.5 rounded-full shrink-0", assistant ? "bg-[#2a9d8f]" : "bg-muted-foreground/50")} />
      {children}
    </div>
  )
}

const LABEL_CLASS = "font-mono text-[10px] uppercase tracking-[0.18em] font-medium"

/** Actions show on hover or keyboard focus, and take no space from the text. */
function Actions({ children }: { children: ReactNode }) {
  return (
    <ActionBarPrimitive.Root
      hideWhenRunning
      className="mt-2 -ml-1.5 flex gap-1 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
    >
      {children}
    </ActionBarPrimitive.Root>
  )
}

function UserMessage() {
  return (
    <MessagePrimitive.Root className="group py-5 px-6">
      <Label>
        <span className={cn(LABEL_CLASS, "text-muted-foreground")}>you</span>
      </Label>
      <div className="pl-4.5 text-sm leading-7 text-foreground/75">
        <div className="whitespace-pre-wrap break-words">
          <MessagePrimitive.Parts />
        </div>
        <Actions>
          <ActionBarPrimitive.Edit asChild>
            <Button variant="ghost" size="icon-xs" aria-label="Edit message" title="Edit message">
              <Pencil />
            </Button>
          </ActionBarPrimitive.Edit>
        </Actions>
      </div>
    </MessagePrimitive.Root>
  )
}

function EditMessage() {
  return (
    <MessagePrimitive.Root className="py-5 px-6">
      <ComposerPrimitive.Root className="rounded-xl border border-[#2a9d8f]/50 bg-card p-3">
        <ComposerPrimitive.Input
          autoFocus
          aria-label="Edit message"
          addAttachmentOnPaste={false}
          className={COMPOSER_INPUT_CLASS}
        />
        <div className="mt-2 flex justify-end gap-2">
          <ComposerPrimitive.Cancel asChild>
            <Button variant="ghost" size="sm">Cancel</Button>
          </ComposerPrimitive.Cancel>
          <ComposerPrimitive.Send asChild>
            <Button size="sm">Save and resend</Button>
          </ComposerPrimitive.Send>
        </div>
      </ComposerPrimitive.Root>
    </MessagePrimitive.Root>
  )
}

/** A pending approval looks the same for every tool; then the tool's own UI, if it has one. */
function ToolCall(props: ToolCallMessagePartProps) {
  if (props.approval && props.result === undefined) return <ToolApproval {...props} />
  const ToolUI = toolUIs[props.toolName] ?? ToolFallback
  return <ToolUI {...props} />
}

const assistantParts = { Text: MarkdownText, Reasoning, tools: { Override: ToolCall } }

function AssistantMessage() {
  const modelId = useAuiState((s) => s.message.metadata.custom.model_id)
  const isRunning = useAuiState((s) => s.message.status?.type === "running")

  return (
    <MessagePrimitive.Root className="group py-5 px-6">
      <Label assistant>
        <span className={cn(LABEL_CLASS, "text-brand-text")}>assistant</span>
        {typeof modelId === "string" && (
          <span
            data-testid="model-chip"
            title={modelId}
            className="font-mono text-[10px] text-muted-foreground px-1.5 py-0.5 rounded bg-muted/40 border border-border/40 max-w-[20ch] truncate"
          >
            {modelId}
          </span>
        )}
      </Label>
      <div className="pl-4.5 text-sm leading-7 text-foreground break-words">
        <MessagePrimitive.Parts components={assistantParts} />
        {isRunning && (
          <span
            data-testid="streaming-cursor"
            className="inline-block w-0.5 h-3.75 bg-[#2a9d8f] ml-0.5 align-middle"
            style={{ animation: "blink 1s steps(1) infinite" }}
          />
        )}
        <Actions>
          <ActionBarPrimitive.Copy asChild>
            <Button variant="ghost" size="icon-xs" aria-label="Copy answer" title="Copy answer">
              <AuiIf condition={(s) => s.message.isCopied}><Check /></AuiIf>
              <AuiIf condition={(s) => !s.message.isCopied}><Copy /></AuiIf>
            </Button>
          </ActionBarPrimitive.Copy>
          <ActionBarPrimitive.Reload asChild>
            <Button variant="ghost" size="icon-xs" aria-label="Regenerate answer" title="Regenerate answer">
              <RefreshCw />
            </Button>
          </ActionBarPrimitive.Reload>
        </Actions>
      </div>
    </MessagePrimitive.Root>
  )
}

function Message() {
  const role = useAuiState((s) => s.message.role)
  const isEditing = useAuiState((s) => s.message.composer.isEditing)
  if (isEditing) return <EditMessage />
  return role === "user" ? <UserMessage /> : <AssistantMessage />
}

function EmptyThread() {
  const isLoading = useAuiState((s) => s.thread.isLoading)
  return isLoading ? (
    <div role="status" aria-label="Loading conversation" className="space-y-3 p-6">
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  ) : (
    <div className="h-full flex items-center justify-center text-muted-foreground px-6 py-4">
      <p className="font-mono text-sm">What can I help you with today?</p>
    </div>
  )
}

/** The messages. `children` go below them: run errors and the composer. */
export function Thread({ children }: { children: ReactNode }) {
  return (
    <ThreadPrimitive.Root className="relative flex flex-col h-full">
      <ThreadPrimitive.Viewport tabIndex={0} aria-label="Conversation" role="region" className="flex-1 overflow-y-auto divide-y divide-border/60 outline-none">
        <AuiIf condition={(s) => s.thread.messages.length === 0}>
          <EmptyThread />
        </AuiIf>
        <ThreadPrimitive.Messages>{() => <Message />}</ThreadPrimitive.Messages>
      </ThreadPrimitive.Viewport>
      <div className="relative">
        <ThreadPrimitive.ScrollToBottom asChild>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Scroll to the latest message"
            className="absolute -top-10 left-1/2 -translate-x-1/2 rounded-full disabled:invisible"
          >
            <ArrowDown />
          </Button>
        </ThreadPrimitive.ScrollToBottom>
        {children}
      </div>
    </ThreadPrimitive.Root>
  )
}
