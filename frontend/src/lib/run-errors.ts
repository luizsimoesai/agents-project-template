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
  ContextOverflowError:
    "The message and the assistant's instructions do not fit this model's context window. Send a shorter message, pick a model with a larger window, or ask an admin to check context_window in Admin → Models.",
}

const GENERIC =
  "The assistant could not answer. Try again, or ask an admin to check this model and its provider."

export function describeRunError(err: unknown): string {
  if (err instanceof Error) {
    if (err.name in MESSAGES) return MESSAGES[err.name]!
    const type = err.message.split(":", 1)[0]!.trim()
    if (type in MESSAGES) return MESSAGES[type]!
  }
  return GENERIC
}
