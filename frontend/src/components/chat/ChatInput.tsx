import { useState } from "react"
import { ArrowUp } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { ModelRead } from "@/lib/types"
import { COMPOSER_INPUT_CLASS, COMPOSER_PLACEHOLDER, ComposerFrame, hasNoModels } from "./ComposerFrame"

interface ChatInputProps {
  onSubmit: (message: string) => void
  disabled?: boolean
  models?: ModelRead[]
}

/** Starts a conversation. Once it exists, the chat has its own `Composer`. */
export function ChatInput({ onSubmit, disabled, models }: ChatInputProps) {
  const [value, setValue] = useState("")
  const blocked = disabled || hasNoModels(models) || !value.trim()

  function send() {
    if (blocked) return
    onSubmit(value.trim())
    setValue("")
  }

  return (
    <ComposerFrame models={models} centered>
      <textarea
        autoFocus
        rows={1}
        aria-label="Message"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return
          e.preventDefault()
          send()
        }}
        placeholder={COMPOSER_PLACEHOLDER}
        disabled={disabled}
        className={COMPOSER_INPUT_CLASS}
      />
      <Button
        onClick={send}
        aria-label="Send message"
        disabled={blocked}
        size="icon"
        className="shrink-0 rounded-lg bg-[#2a9d8f]"
      >
        <ArrowUp size={14} />
      </Button>
    </ComposerFrame>
  )
}
