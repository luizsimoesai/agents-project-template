import { useNavigate } from "react-router"
import { Button } from "@/components/ui/button"
import { useAuthStore } from "@/lib/store/auth"
import { useModels } from "@/lib/hooks/useModels"
import { useProviders } from "@/lib/hooks/useProviders"
import { useUpdateProgress } from "@/lib/hooks/useSetup"
import { PROVIDER_LABELS, isConfigured } from "./ProviderCard"
import type { CreatedAssistant } from "./AssistantStep"

const SOURCE_LABEL = { env: "environment", db: "saved", none: "not set" } as const

export function SummaryStep({ assistant }: { assistant?: CreatedAssistant }) {
  const navigate = useNavigate()
  const email = useAuthStore((s) => s.user?.email)
  const { data: providers } = useProviders()
  const { data: models } = useModels()
  const progress = useUpdateProgress()

  async function start() {
    // SetupGate leaves /setup once the status is "done", following ?next=.
    const next = assistant ? `/assistants/${assistant.id}/threads` : "/assistants"
    navigate(`/setup?${new URLSearchParams({ next })}`, { replace: true })
    await progress.mutateAsync({ status: "done", step: "summary" })
  }

  return (
    <section aria-labelledby="summary-heading" className="flex flex-col gap-5">
      <h2 id="summary-heading" className="text-lg font-semibold">
        You're all set
      </h2>
      <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-[8rem_1fr]">
        <dt className="text-muted-foreground">Account</dt>
        <dd>{email}</dd>
        <dt className="text-muted-foreground">Providers</dt>
        <dd>
          <ul>
            {(providers ?? []).filter(isConfigured).map((p) => (
              <li key={p.provider}>
                {PROVIDER_LABELS[p.provider] ?? p.provider} ({SOURCE_LABEL[p.source]})
              </li>
            ))}
          </ul>
        </dd>
        <dt className="text-muted-foreground">Models</dt>
        <dd>
          <ul>
            {(models ?? []).map((m) => (
              <li key={m.model_id}>{m.is_default ? `${m.display_name} (default)` : m.display_name}</li>
            ))}
          </ul>
        </dd>
        <dt className="text-muted-foreground">Assistant</dt>
        <dd>{assistant ? assistant.name : "No assistant yet"}</dd>
      </dl>
      {progress.isError && (
        <p role="alert" className="text-sm text-destructive">
          {progress.error.message}
        </p>
      )}
      <Button type="button" onClick={start} disabled={progress.isPending}>
        Start chatting
      </Button>
    </section>
  )
}
