import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { Button } from "@/components/ui/button"
import {
  AssistantFields,
  assistantDefaults,
  assistantPayload,
  assistantSchema,
  type AssistantFormData,
} from "@/components/assistants/AssistantFields"
import { useCreateAssistant } from "@/lib/hooks/useAssistants"
import { useModels } from "@/lib/hooks/useModels"

export interface CreatedAssistant {
  id: string
  name: string
}

export function AssistantStep({ onDone }: { onDone: (assistant?: CreatedAssistant) => void }) {
  const { data: models } = useModels()
  const create = useCreateAssistant()
  const defaultModel = models?.find((m) => m.is_default)?.model_id ?? models?.[0]?.model_id ?? ""
  const form = useForm<AssistantFormData>({
    resolver: zodResolver(assistantSchema),
    values: assistantDefaults(undefined, defaultModel),
    resetOptions: { keepDirtyValues: true },
  })

  async function onSubmit(data: AssistantFormData) {
    const created = await create.mutateAsync(assistantPayload(data))
    onDone({ id: created.assistant_id, name: created.name ?? data.name })
  }

  return (
    <section aria-labelledby="assistant-heading" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="assistant-heading" className="text-lg font-semibold">
          Create your first assistant
        </h2>
        <p className="text-sm text-muted-foreground">Optional. You can add more later.</p>
      </div>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        <AssistantFields form={form} models={models} compact />
        {create.isError && (
          <p role="alert" className="text-sm text-destructive">
            {create.error.message}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button type="button" variant="outline" onClick={() => onDone(undefined)}>
            Skip for now
          </Button>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? "Creating…" : "Create assistant"}
          </Button>
        </div>
      </form>
    </section>
  )
}
