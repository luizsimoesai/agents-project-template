import { useState } from "react"
import { toast } from "sonner"
import { Pencil, Plus, Star, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { useAllModels, useDeleteModel, useRetiringModelUsage, useSetModelDefault } from "@/lib/hooks/useModels"
import { ModelForm } from "./ModelForm"
import { ModelRetirementNotice } from "./ModelRetirementNotice"
import { retirementLabel } from "@/lib/model-retirement"
import type { ModelRead } from "@/lib/types"

export function AdminModelTable() {
  const [formOpen, setFormOpen] = useState(false)
  const [editingModel, setEditingModel] = useState<ModelRead | undefined>()
  const { data: models, isLoading } = useAllModels()
  const { data: usage } = useRetiringModelUsage()
  const deleteModel = useDeleteModel()
  const setDefault = useSetModelDefault()

  function handleEdit(model: ModelRead) {
    setEditingModel(model)
    setFormOpen(true)
  }

  function handleNew() {
    setEditingModel(undefined)
    setFormOpen(true)
  }

  async function handleDelete(id: string) {
    try {
      await deleteModel.mutateAsync(id)
      toast.success("Model removed")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove")
    }
  }

  async function handleSetDefault(model: ModelRead) {
    try {
      await setDefault.mutateAsync(model.id)
      toast.success(`"${model.display_name}" set as default`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to set default")
    }
  }

  return (
    <div className="space-y-4">
      <ModelRetirementNotice models={models ?? []} usage={usage} />
      <div className="flex justify-end">
        <Button
          size="sm"
          className="font-mono text-xs gap-1"
          style={{ backgroundColor: "#2a9d8f" }}
          onClick={handleNew}
        >
          <Plus size={12} />
          new model
        </Button>
      </div>

      <div className="border border-border rounded-md overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="font-mono text-xs">name</TableHead>
              <TableHead className="font-mono text-xs">model_id</TableHead>
              <TableHead className="font-mono text-xs">provider</TableHead>
              <TableHead className="font-mono text-xs">base_url</TableHead>
              <TableHead className="font-mono text-xs">status</TableHead>
              <TableHead className="font-mono text-xs w-30">actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading
              ? Array.from({ length: 3 }).map((_, i) => (
                  <TableRow key={i}>
                    {Array.from({ length: 6 }).map((_, j) => (
                      <TableCell key={j}>
                        <Skeleton className="h-4 w-full" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              : (models ?? []).map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-1">
                        {m.display_name}
                        {m.is_default && (
                          <Star size={12} style={{ color: "#2a9d8f" }} />
                        )}
                      </div>
                      {m.retirement && (
                        <Badge variant="destructive" className="mt-1 font-mono text-xs">
                          {retirementLabel(m.retirement)}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{m.model_id}</TableCell>
                    <TableCell className="font-mono text-xs">{m.provider}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground truncate max-w-[160px]">
                      {m.base_url ?? "—"}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={m.is_active ? "outline" : "secondary"}
                        className="font-mono text-xs"
                      >
                        {m.is_active ? "active" : "inactive"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => handleEdit(m)}
                        >
                          <Pencil size={12} />
                        </Button>
                        {!m.is_default && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-foreground"
                            title="Set as default"
                            onClick={() => handleSetDefault(m)}
                          >
                            <Star size={12} />
                          </Button>
                        )}
                        <AlertDialog>
                          <AlertDialogTrigger
                            render={
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-destructive hover:bg-destructive/10"
                                disabled={m.is_default}
                                title={
                                  m.is_default
                                    ? "Cannot delete the default model"
                                    : "Delete"
                                }
                              />
                            }
                          >
                            <Trash2 size={12} />
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle className="font-mono">
                                delete model?
                              </AlertDialogTitle>
                              <AlertDialogDescription>
                                Model <strong>{m.display_name}</strong> will be permanently
                                removed.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>cancel</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => handleDelete(m.id)}
                                className="bg-destructive hover:bg-destructive/90"
                              >
                                delete
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
          </TableBody>
        </Table>
      </div>

      <p className="text-xs text-muted-foreground font-mono">
        {(models ?? []).length} model{(models ?? []).length !== 1 ? "s" : ""}
      </p>

      <ModelForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        model={editingModel}
      />
    </div>
  )
}
