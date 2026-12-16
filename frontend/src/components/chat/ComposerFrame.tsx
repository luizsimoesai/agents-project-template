import type { ReactNode } from "react"
import type { ModelRead } from "@/lib/types"
import { ModelPicker } from "./ModelPicker"

/** Shared by both composers: the chat's and the one that starts a conversation. */
export const COMPOSER_INPUT_CLASS =
  "field-sizing-content resize-none min-h-12 max-h-40 w-full flex-1 bg-transparent font-mono text-sm outline-none placeholder:text-muted-foreground disabled:opacity-50"
export const COMPOSER_PLACEHOLDER = "Message... (Enter to send)"

/** The catalogue loaded and has nothing to answer with. */
export function hasNoModels(models: ModelRead[] | undefined): boolean {
  return models?.length === 0
}

interface ComposerFrameProps {
  models?: ModelRead[]
  /** Leave out to hide the picker. */
  picker?: { value: string; onChange: (modelId: string) => void; disabled?: boolean }
  centered?: boolean
  children: ReactNode
}

export function ComposerFrame({ models, picker, centered, children }: ComposerFrameProps) {
  return (
    <div className={centered ? "w-full" : "border-t border-border/60 px-4 py-3"}>
      <div className="bg-card border border-border rounded-xl shadow-sm focus-within:border-[#2a9d8f]/50 focus-within:ring-2 focus-within:ring-[#2a9d8f]/10 transition-all overflow-hidden">
        {picker && models && models.length > 0 && (
          <div className="flex items-center px-2 py-1 border-b border-border/40 bg-muted/20">
            <ModelPicker compact models={models} {...picker} />
          </div>
        )}
        {hasNoModels(models) && (
          <div className="flex items-center px-3 py-2 border-b border-border/40 bg-muted/20">
            <p className="font-mono text-xs text-muted-foreground">
              No model configured — ask an admin to add one in /admin.
            </p>
          </div>
        )}
        <div className="relative flex items-end gap-2 px-3 py-2">{children}</div>
      </div>
      <p className="text-center font-mono text-[10px] text-muted-foreground mt-2 tracking-wide">
        shift+enter for new line
      </p>
    </div>
  )
}
