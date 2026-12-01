import { useId, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { PasswordField } from "@/components/auth/PasswordField"
import { ConfirmPasswordDialog } from "@/components/auth/ConfirmPasswordDialog"
import { TextField } from "@/components/forms/TextField"
import { useDeleteProvider, useSaveProvider, useTestProvider } from "@/lib/hooks/useProviders"
import type { ProviderName, ProviderStatus } from "@/lib/types"

export const PROVIDER_LABELS: Record<ProviderName, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  openrouter: "OpenRouter",
  ollama: "Ollama",
  fake: "Fake (test only)",
}

export const DEFAULT_OLLAMA_URL = "http://localhost:11434"

export function isConfigured(p: ProviderStatus): boolean {
  return p.source !== "none" && p.status === "ok"
}

interface ProviderCardProps {
  provider: ProviderStatus
  /** Ollama only: the model name, kept by the wizard for the Models step. */
  ollamaModel?: string
  onOllamaModelChange?: (name: string) => void
}

type Pending = { kind: "save" } | { kind: "remove" } | null

export function ProviderCard({ provider, ollamaModel = "", onOllamaModelChange }: ProviderCardProps) {
  const name = provider.provider
  const label = PROVIDER_LABELS[name] ?? name
  const isOllama = name === "ollama"
  const headingId = useId()
  const [apiKey, setApiKey] = useState("")
  const [baseUrl, setBaseUrl] = useState(provider.base_url ?? DEFAULT_OLLAMA_URL)
  const [pending, setPending] = useState<Pending>(null)
  const [inputError, setInputError] = useState<string | null>(null)
  const save = useSaveProvider()
  const remove = useDeleteProvider()
  const test = useTestProvider()

  const fromEnv = provider.source === "env"
  const value = isOllama ? baseUrl.trim() : apiKey.trim()

  function runTest() {
    test.mutate({
      provider: name,
      ...(isOllama
        ? { baseUrl: value || undefined, model: ollamaModel.trim() || undefined }
        : { apiKey: value || undefined }),
    })
  }

  function askToSave() {
    if (!value) {
      setInputError(isOllama ? "Enter the server URL" : "Enter an API key")
      return
    }
    setInputError(null)
    setPending({ kind: "save" })
  }

  async function confirm(password: string) {
    if (pending?.kind === "remove") {
      await remove.mutateAsync({ provider: name, currentPassword: password })
    } else {
      await save.mutateAsync({
        provider: name,
        currentPassword: password,
        ...(isOllama ? { baseUrl: value } : { apiKey: value }),
      })
      setApiKey("")
    }
    test.reset()
  }

  const result = test.data
    ? test.data.ok
      ? "Connected"
      : (test.data.error ?? "Connection failed")
    : test.isError
      ? test.error.message
      : null

  return (
    <div
      role="group"
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-lg border p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={headingId} className="font-medium">
          {label}
        </h3>
        {fromEnv ? (
          <Badge variant="secondary">Configured via environment</Badge>
        ) : isConfigured(provider) ? (
          <Badge variant="outline">Connected</Badge>
        ) : null}
      </div>

      {provider.masked && !isOllama && (
        <p className="font-mono text-sm text-muted-foreground">{provider.masked}</p>
      )}
      {provider.status === "undecryptable" && (
        <p className="text-sm text-destructive">Credential cannot be decrypted, re-enter it.</p>
      )}
      {fromEnv && isOllama && provider.base_url && (
        <p className="font-mono text-sm text-muted-foreground">{provider.base_url}</p>
      )}

      {!fromEnv && (
        <>
          {isOllama ? (
            <TextField
              id={`${name}-base-url`}
              label="Server URL"
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              error={inputError ?? undefined}
            />
          ) : (
            <PasswordField
              id={`${name}-api-key`}
              label="API key"
              autoComplete="off"
              placeholder={provider.masked ? "Enter a new key to replace it" : undefined}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              error={inputError ?? undefined}
            />
          )}
        </>
      )}
      {isOllama && onOllamaModelChange && (
        <TextField
          id="ollama-model"
          label="Model name"
          placeholder="llama3.2"
          hint="Offered in the next step."
          value={ollamaModel}
          onChange={(e) => onOllamaModelChange(e.target.value)}
        />
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={runTest} disabled={test.isPending}>
          {test.isPending ? "Testing…" : "Test connection"}
        </Button>
        {!fromEnv && (
          <Button type="button" size="sm" onClick={askToSave}>
            Save
          </Button>
        )}
        {!fromEnv && provider.source === "db" && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setPending({ kind: "remove" })}
          >
            Remove
          </Button>
        )}
      </div>
      <p
        role="status"
        className={result === "Connected" ? "text-sm text-emerald-600 dark:text-emerald-400" : "text-sm text-destructive"}
      >
        {result}
      </p>

      <ConfirmPasswordDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        onConfirm={confirm}
        description={
          pending?.kind === "remove"
            ? `Enter your password to remove the ${label} credential.`
            : `Enter your password to save the ${label} credential.`
        }
      />
    </div>
  )
}
