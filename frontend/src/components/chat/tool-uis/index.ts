import type { ToolCallMessagePartComponent } from "@assistant-ui/react"
import { SubagentTask } from "./SubagentTask"
import { TodoList } from "./TodoList"

/** UI by tool name, as the model sees it. A tool that is not here uses `ToolFallback`. */
export const toolUIs: Record<string, ToolCallMessagePartComponent> = {
  task: SubagentTask,
  write_todos: TodoList,
}
