import { type CatalogueModel, findCatalogueReplacement, formatRetirementDate } from "@/lib/model-retirement"
import type { ModelRetirement } from "@/lib/types"

/**
 * Readable text for a failed agent run.
 *
 * Aegra streams only "<ExceptionType>: execution failed" (the full message
 * stays in the run record), and the SDK's StreamError puts the type in
 * `name`. Known types from src/agent/model.py, the credential service and the
 * conversation summary (LangChain's ContextOverflowError) are explained; anything else gets a generic message.
 */
const MESSAGES: Record<string, string> = {
  MissingCredentialError:
    "No API key is configured for this model's provider. An admin can add one in Admin → Providers.",
  UndecryptableCredentialError:
    "The provider key for this model cannot be decrypted. An admin must enter it again in Admin → Providers.",
  ModelNotAvailableError:
    "This model is not available. An admin can add it in Admin → Models, or pick another model.",
  ModelShutDownError:
    "This model was shut down by its provider. Pick another model, or ask an admin to add a replacement in Admin → Models.",
  CheckpointNotFound:
    "This message cannot be edited or regenerated any more. Send a new one instead.",
  ContextOverflowError:
    "The message and the assistant's instructions do not fit this model's context window. Send a shorter message, pick a model with a larger window, or ask an admin to check context_window in Admin → Models.",
}

const GENERIC =
  "The assistant could not answer. Try again, or ask an admin to check this model and its provider."

/** The model a run used, as the catalogue describes it. */
export interface RunModel {
  model_id: string
  retirement?: ModelRetirement | null
}

function errorType(err: unknown): string | undefined {
  // A run that fails mid-stream arrives as Aegra's event: {error: type, message}.
  const { name, error, message } = Object(err) as Record<string, unknown>
  for (const type of [name, error]) {
    if (typeof type === "string" && type in MESSAGES) return type
  }
  return typeof message === "string" ? message.split(":", 1)[0]!.trim() : undefined
}

/** `catalogue`: where to look for a model to suggest in place of one that was shut down. */
export function describeRunError(
  err: unknown,
  model?: RunModel,
  catalogue: CatalogueModel[] = [],
): string {
  const type = errorType(err)
  if (type === "ModelShutDownError" && model?.retirement) {
    const { date, replacement } = model.retirement
    const shutDown = `${model.model_id} was shut down by its provider on ${formatRetirementDate(date)}.`
    const available = findCatalogueReplacement(model.model_id, model.retirement, catalogue)
    if (available) return `${shutDown} Pick another model: we suggest ${available}.`
    return `${shutDown} Pick another model: the provider suggests ${replacement}. If it is not in the list, ask an admin to add it in Admin → Models.`
  }
  return (type && MESSAGES[type]) || GENERIC
}
