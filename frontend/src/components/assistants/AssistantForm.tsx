import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { toast } from "sonner"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { useCreateAssistant, useUpdateAssistant } from "@/lib/hooks/useAssistants"
import type { AssistantRead } from "@/lib/types"
import {
  AssistantFields,
  assistantDefaults,
  assistantPayload,
  assistantSchema,
  type AssistantFormData,
} from "./AssistantFields"

interface AssistantFormProps {
  open: boolean
  onClose: () => void
  assistant?: AssistantRead
}

export function AssistantForm({ open, onClose, assistant }: AssistantFormProps) {
  const createAssistant = useCreateAssistant()
  const updateAssistant = useUpdateAssistant(assistant?.assistant_id ?? "")
  const form = useForm<AssistantFormData>({
    resolver: zodResolver(assistantSchema),
    values: assistantDefaults(assistant),
  })
  const {
    handleSubmit,
    reset,
    formState: { isSubmitting },
  } = form

  async function onSubmit(data: AssistantFormData) {
    const payload = assistantPayload(data, assistant)
    try {
      if (assistant) {
        await updateAssistant.mutateAsync(payload)
        toast.success("Assistant updated")
      } else {
        await createAssistant.mutateAsync(payload)
        toast.success("Assistant created")
      }
      reset()
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save")
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-mono text-sm">
            {assistant ? "edit assistant" : "new assistant"}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 mt-2">
          <AssistantFields form={form} assistant={assistant} />
          <div className="flex gap-2 pt-1">
            <Button
              type="submit"
              disabled={isSubmitting}
              className="flex-1"
              style={{ backgroundColor: "#2a9d8f" }}
            >
              {isSubmitting ? "saving..." : "save"}
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
