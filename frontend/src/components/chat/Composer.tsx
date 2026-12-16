import { AuiIf, ComposerPrimitive, useAuiState } from "@assistant-ui/react"
import { ArrowUp, Square } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { ModelRead } from "@/lib/types"
import { COMPOSER_INPUT_CLASS, COMPOSER_PLACEHOLDER, ComposerFrame } from "./ComposerFrame"

interface ComposerProps {
  models?: ModelRead[]
  selectedModelId: string
  onModelChange: (modelId: string) => void
}

export function Composer({ models, selectedModelId, onModelChange }: ComposerProps) {
  const isRunning = useAuiState((s) => s.thread.isRunning)

  return (
    <ComposerPrimitive.Root>
      <ComposerFrame
        models={models}
        picker={{ value: selectedModelId, onChange: onModelChange, disabled: isRunning }}
      >
        <ComposerPrimitive.Input
          autoFocus
          rows={1}
          aria-label="Message"
          addAttachmentOnPaste={false}
          placeholder={COMPOSER_PLACEHOLDER}
          className={COMPOSER_INPUT_CLASS}
        />
        <AuiIf condition={(s) => s.thread.isRunning}>
          <ComposerPrimitive.Cancel asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Stop"
              className="shrink-0 rounded-lg border border-destructive/40 text-destructive hover:bg-destructive/10"
            >
              <Square size={12} />
            </Button>
          </ComposerPrimitive.Cancel>
        </AuiIf>
        <AuiIf condition={(s) => !s.thread.isRunning}>
          <ComposerPrimitive.Send asChild>
            <Button aria-label="Send message" size="icon" className="shrink-0 rounded-lg bg-[#2a9d8f]">
              <ArrowUp size={14} />
            </Button>
          </ComposerPrimitive.Send>
        </AuiIf>
      </ComposerFrame>
    </ComposerPrimitive.Root>
  )
}
