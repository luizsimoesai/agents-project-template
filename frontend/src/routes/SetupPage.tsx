import { useState } from "react"
import { useNavigate } from "react-router"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { AccountStep } from "@/components/setup/AccountStep"
import { AssistantStep, type CreatedAssistant } from "@/components/setup/AssistantStep"
import { ModelsStep } from "@/components/setup/ModelsStep"
import { ProvidersStep } from "@/components/setup/ProvidersStep"
import { StepIndicator } from "@/components/setup/StepIndicator"
import { SummaryStep } from "@/components/setup/SummaryStep"
import { useSetupStatus, useUpdateProgress } from "@/lib/hooks/useSetup"
import type { OnboardingStep } from "@/lib/types"
import Loading from "@/routes/Loading"

export default function SetupPage() {
  const navigate = useNavigate()
  const { data: status, isError, refetch } = useSetupStatus()
  const progress = useUpdateProgress()
  // The step on screen when it differs from the saved one (Back). Saving a
  // step clears it, so the page follows the server again.
  const [viewing, setViewing] = useState<OnboardingStep | null>(null)
  // Not credentials: the Ollama model name feeds the Models step, and the
  // created assistant feeds the summary.
  const [ollamaModel, setOllamaModel] = useState<string | undefined>()
  const [assistant, setAssistant] = useState<CreatedAssistant | undefined>()

  if (isError && !status) {
    return (
      <main className="min-h-screen bg-background flex flex-col items-center justify-center gap-3 p-6">
        <p role="alert">Could not reach the server.</p>
        <Button variant="outline" onClick={() => refetch()}>
          Try again
        </Button>
      </main>
    )
  }
  if (!status) return <Loading />

  const saved: OnboardingStep = status.needs_admin ? "account" : status.onboarding_step
  const step: OnboardingStep = status.needs_admin ? "account" : (viewing ?? saved)
  const canSkip = step !== "account" && step !== "summary"

  async function goTo(next: OnboardingStep) {
    await progress.mutateAsync({ status: "in_progress", step: next })
    setViewing(null)
  }

  async function skip() {
    await progress.mutateAsync({ status: "skipped", step })
    navigate("/admin")
  }

  function body() {
    switch (step) {
      case "account":
        return <AccountStep />
      case "providers":
        return (
          <ProvidersStep
            initialOllamaModel={ollamaModel}
            busy={progress.isPending}
            onContinue={(name) => {
              setOllamaModel(name)
              void goTo("models")
            }}
          />
        )
      case "models":
        return (
          <ModelsStep
            ollamaModel={ollamaModel}
            onBack={() => setViewing("providers")}
            onDone={() => void goTo("assistant")}
          />
        )
      case "assistant":
        return (
          <AssistantStep
            onDone={(created) => {
              setAssistant(created)
              void goTo("summary")
            }}
          />
        )
      case "summary":
        return <SummaryStep assistant={assistant} />
    }
  }

  return (
    <main className="min-h-screen bg-background px-4 py-8 sm:py-12">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
        <header className="flex flex-col gap-4">
          <h1 className="text-2xl font-semibold">Welcome! Let's get your agent workspace ready.</h1>
          <StepIndicator current={step} />
        </header>
        <Card>
          <CardContent className="p-6">{body()}</CardContent>
        </Card>
        {progress.isError && (
          <p role="alert" className="text-center text-sm text-destructive">
            {progress.error.message}
          </p>
        )}
        {canSkip && (
          <div className="flex flex-col items-center gap-1 text-center">
            <Button variant="link" onClick={skip} disabled={progress.isPending}>
              Skip setup
            </Button>
            <p className="text-xs text-muted-foreground">
              You can resume it later from the Admin panel.
            </p>
          </div>
        )}
      </div>
    </main>
  )
}
