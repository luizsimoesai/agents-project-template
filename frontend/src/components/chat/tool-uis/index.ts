import type { ToolCallMessagePartComponent } from "@assistant-ui/react"

/** UI by tool name. A tool that is not here uses `ToolFallback`. */
export const toolUIs: Record<string, ToolCallMessagePartComponent> = {}
