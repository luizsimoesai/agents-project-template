import { useId, useState } from "react"
import { useFormState, useWatch, type UseFormReturn } from "react-hook-form"
import { z } from "zod"
import { ChevronDown } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { GRAPH_TYPES } from "@/lib/graph-types"
import { ASSISTANT_ICONS, DEFAULT_ICON_KEY, getAssistantIcon } from "@/lib/icon-map"
import type { AssistantRead, ModelRead } from "@/lib/types"

export const assistantSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  description: z.string().optional(),
  graph_id: z.string().min(1),
  system_prompt: z.string().optional(),
  icon: z.string().optional(),
  model: z.string().optional(),
})

export type AssistantFormData = z.infer<typeof assistantSchema>

export function assistantDefaults(assistant?: AssistantRead, model = ""): AssistantFormData {
  return {
    name: assistant?.name ?? "",
    description: assistant?.description ?? "",
    graph_id: assistant?.graph_id ?? GRAPH_TYPES[0]?.graph_id ?? "agent",
    system_prompt: (assistant?.context as { system_prompt?: string })?.system_prompt ?? "",
    icon: (assistant?.metadata?.icon as string) ?? DEFAULT_ICON_KEY,
    model,
  }
}

/**
 * Request body for create/update. Aegra enforces a UNIQUE (user_id, graph_id,
 * config) index, so two assistants of the same type with the same prompt
 * would collide with 409. A per-assistant uuid in context.client_id — new on
 * create, kept on edit — keeps each row distinct.
 */
export function assistantPayload(data: AssistantFormData, assistant?: AssistantRead) {
  const existing = assistant?.context?.["client_id"]
  const clientId = typeof existing === "string" ? existing : crypto.randomUUID()
  return {
    name: data.name,
    description: data.description || undefined,
    graph_id: data.graph_id,
    // The model goes in the runtime context (src/agent/model.py Context):
    // Aegra rejects config.configurable together with context.
    context: {
      client_id: clientId,
      ...(data.model ? { model: data.model } : {}),
      ...(data.system_prompt ? { system_prompt: data.system_prompt } : {}),
    },
    metadata: { icon: data.icon ?? DEFAULT_ICON_KEY },
  }
}

interface AssistantFieldsProps {
  form: UseFormReturn<AssistantFormData>
  /** Editing: the agent type is fixed and shown as text. */
  assistant?: AssistantRead
  /** When given, a model picker is shown (writes context.model). */
  models?: ModelRead[]
  /** Hide the icon picker and description (compact wizard layout). */
  compact?: boolean
}

export function AssistantFields({ form, assistant, models, compact = false }: AssistantFieldsProps) {
  const id = useId()
  const [popoverOpen, setPopoverOpen] = useState(false)
  const { register, setValue, control } = form
  // Subscribe here, not through the parent's form object: the parent may be
  // memoized (React Compiler) and would not re-render this block on change.
  const { errors } = useFormState({ control })
  const [selectedGraphId, iconKey, model] = useWatch({ control, name: ["graph_id", "icon", "model"] })
  const selectedIconKey = iconKey ?? DEFAULT_ICON_KEY
  const selectedModel = model ?? ""
  const SelectedIcon = getAssistantIcon(selectedIconKey)
  const selectedIconLabel =
    ASSISTANT_ICONS.find((i) => i.key === selectedIconKey)?.label ?? "Sparkles"

  return (
    <div className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Agent type</legend>
        {assistant ? (
          <p className="text-sm text-muted-foreground">
            {GRAPH_TYPES.find((g) => g.graph_id === assistant.graph_id)?.label ?? assistant.graph_id}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2">
            {GRAPH_TYPES.map((g) => {
              const selected = selectedGraphId === g.graph_id
              return (
                <label
                  key={g.graph_id}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 transition-colors has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
                    selected
                      ? "border-[#2a9d8f] bg-[#2a9d8f]/8"
                      : "border-border/60 hover:border-[#2a9d8f]/40 hover:bg-[#2a9d8f]/5",
                  )}
                >
                  <input
                    type="radio"
                    value={g.graph_id}
                    className="mt-1 accent-[#2a9d8f]"
                    {...register("graph_id")}
                  />
                  <span>
                    <span
                      className={cn(
                        "block text-sm font-medium",
                        "text-foreground",
                      )}
                    >
                      {g.label}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{g.description}</span>
                  </span>
                </label>
              )
            })}
          </div>
        )}
      </fieldset>

      {!compact && (
        <div className="space-y-1.5">
          <Label id={`${id}-icon`}>Icon</Label>
          <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
            <PopoverTrigger
              aria-labelledby={`${id}-icon`}
              className="flex w-full items-center gap-2.5 rounded-md border border-input bg-background px-3 py-2 text-sm transition-colors hover:bg-accent"
            >
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#2a9d8f]">
                <SelectedIcon size={14} className="text-white" />
              </div>
              <span className="flex-1 text-left text-foreground">{selectedIconLabel}</span>
              <ChevronDown size={14} className="shrink-0 text-muted-foreground" />
            </PopoverTrigger>
            <PopoverContent className="w-auto p-2" align="start">
              <div className="grid grid-cols-6 gap-1.5">
                {ASSISTANT_ICONS.map((item) => {
                  const Icon = item.icon
                  const isSelected = item.key === selectedIconKey
                  return (
                    <button
                      key={item.key}
                      type="button"
                      title={item.label}
                      aria-label={item.label}
                      aria-pressed={isSelected}
                      onClick={() => {
                        setValue("icon", item.key)
                        setPopoverOpen(false)
                      }}
                      className={cn(
                        "flex h-9 w-9 items-center justify-center rounded-md transition-colors",
                        isSelected
                          ? "bg-[#2a9d8f] text-white"
                          : "text-muted-foreground hover:bg-accent hover:text-foreground",
                      )}
                    >
                      <Icon size={16} />
                    </button>
                  )
                })}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      )}

      <div className="space-y-1">
        <Label htmlFor={`${id}-name`}>Name</Label>
        <Input
          id={`${id}-name`}
          aria-invalid={!!errors.name}
          aria-describedby={errors.name ? `${id}-name-error` : undefined}
          {...register("name")}
        />
        {errors.name && (
          <p id={`${id}-name-error`} className="text-xs text-destructive">
            {errors.name.message}
          </p>
        )}
      </div>

      {!compact && (
        <div className="space-y-1">
          <Label htmlFor={`${id}-description`}>Description</Label>
          <Input id={`${id}-description`} {...register("description")} />
        </div>
      )}

      {models && models.length > 0 && (
        <div className="space-y-1">
          <Label id={`${id}-model`}>Model</Label>
          <Select
            value={selectedModel}
            onValueChange={(v) => {
              if (typeof v === "string") setValue("model", v)
            }}
          >
            <SelectTrigger aria-labelledby={`${id}-model`} className="w-full">
              <SelectValue placeholder="Select a model">
                {models.find((m) => m.model_id === selectedModel)?.display_name}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {models.map((m) => (
                <SelectItem key={m.model_id} value={m.model_id}>
                  {m.display_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <div className="space-y-1">
        <Label htmlFor={`${id}-prompt`}>System prompt</Label>
        <Textarea
          id={`${id}-prompt`}
          {...register("system_prompt")}
          placeholder="You are a helpful assistant..."
          className="min-h-28 font-mono text-sm"
        />
      </div>
    </div>
  )
}
