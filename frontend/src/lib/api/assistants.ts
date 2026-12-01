import { throwOnError } from "./errors"
import { apiClient } from "./client"
import { fetchThreadsByAssistant, deleteThread } from "./threads"
import type { AssistantRead, AssistantCreate, AssistantUpdate } from "@/lib/types"

export async function fetchAssistants(): Promise<AssistantRead[]> {
  const res = await apiClient("/assistants", { base: "langgraph" })
  if (!res.ok) return throwOnError(res, "Failed to fetch assistants")
  const data = await res.json()
  const all: AssistantRead[] = Array.isArray(data) ? data : (data.assistants ?? [])
  return all.filter((a) => a.metadata?.created_by !== "system")
}

export async function fetchAssistant(id: string): Promise<AssistantRead> {
  const res = await apiClient(`/assistants/${id}`, { base: "langgraph" })
  if (!res.ok) return throwOnError(res, "Assistant not found")
  return res.json()
}

export async function createAssistant(data: AssistantCreate): Promise<AssistantRead> {
  const res = await apiClient("/assistants", {
    base: "langgraph",
    method: "POST",
    body: JSON.stringify(data),
  })
  if (!res.ok) return throwOnError(res, "Failed to create assistant")
  return res.json()
}

export async function updateAssistant(
  id: string,
  data: AssistantUpdate
): Promise<AssistantRead> {
  const res = await apiClient(`/assistants/${id}`, {
    base: "langgraph",
    method: "PATCH",
    body: JSON.stringify(data),
  })
  if (!res.ok) return throwOnError(res, "Failed to update assistant")
  return res.json()
}

export async function deleteAssistant(id: string): Promise<void> {
  const threads = await fetchThreadsByAssistant(id)
  await Promise.all(threads.map((t) => deleteThread(t.thread_id)))
  const res = await apiClient(`/assistants/${id}`, { base: "langgraph", method: "DELETE" })
  if (!res.ok) return throwOnError(res, "Failed to delete assistant")
}
