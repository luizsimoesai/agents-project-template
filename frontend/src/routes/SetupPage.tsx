import { useState } from "react"
import { useNavigate } from "react-router"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { AccountStep } from "@/components/setup/AccountStep"
import { ProvidersStep } from "@/components/setup/ProvidersStep"
import { StepIndicator } from "@/components/setup/StepIndicator"
import { useSetupStatus, useUpdateProgress } from "@/lib/hooks/useSetup"
import type { OnboardingStep } from "@/lib/types"
import Loading from "@/routes/Loading"

const PENDING_STEP_TITLES: Partial<Record<OnboardingStep, string>> = {
  models: "Pick models",
  assistant: "Create your first assistant",
  summary: "You're all set",
}

export default function SetupPage() {
  const navigate = useNavigate()
  const { data: status, isError, refetch } = useSetupStatus()
  const progress = useUpdateProgress()
  // Not a credential: the Ollama model name only feeds the Models step.
  const [ollamaModel, setOllamaModel] = useState<string | undefined>()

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
  const step = saved
  const canSkip = step !== "account" && step !== "summary"

  async function goTo(next: OnboardingStep) {
    await progress.mutateAsync({ status: "in_progress", step: next })
  }

  async function skip() {
    await progress.mutateAsync({ status: "skipped", step })
    navigate("/admin")
  }

  return (
    <main className="min-h-screen bg-background px-4 py-8 sm:py-12">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
        <header className="flex flex-col gap-4">
          <h1 className="text-2xl font-semibold">Welcome! Let's get your agent workspace ready.</h1>
          <StepIndicator current={step} />
        </header>
        <Card>
          <CardContent className="p-6">
            {step === "account" ? (
              <AccountStep />
            ) : step === "providers" ? (
              <ProvidersStep
                initialOllamaModel={ollamaModel}
                busy={progress.isPending}
                onContinue={(name) => {
                  setOllamaModel(name)
                  void goTo("models")
                }}
              />
            ) : (
              <section aria-labelledby="step-heading">
                <h2 id="step-heading" className="text-lg font-semibold">
                  {PENDING_STEP_TITLES[step]}
                </h2>
              </section>
            )}
          </CardContent>
        </Card>
        {canSkip && (
          <div className="flex flex-col items-center gap-1 text-center">
            <Button variant="link" onClick={skip} disabled={progress.isPending}>
              Skip setup
            </Button>
            <p className="text-xs text-muted-foreground">
              You can resume it later from the Admin panel.
            </p>
            {progress.isError && (
              <p role="alert" className="text-sm text-destructive">
                {progress.error.message}
              </p>
            )}
          </div>
        )}
      </div>
    </main>
  )
}
