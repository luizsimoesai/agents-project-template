import { useNavigate } from "react-router"
import { Button } from "@/components/ui/button"
import { useSetupStatus, useUpdateProgress } from "@/lib/hooks/useSetup"

/** Shown in Admin after "Skip setup"; takes the admin back to the saved step. */
export function ResumeSetupBanner() {
  const navigate = useNavigate()
  const { data: status } = useSetupStatus()
  const progress = useUpdateProgress()
  if (status?.onboarding_status !== "skipped") return null

  async function resume() {
    await progress.mutateAsync({ status: "in_progress", step: status!.onboarding_step })
    navigate("/setup")
  }

  return (
    <div
      role="region"
      aria-label="Setup"
      className="mb-6 flex flex-col gap-3 rounded-lg border border-[#2a9d8f]/40 bg-[#2a9d8f]/5 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-sm">
        Setup isn't finished. Pick up where you left off to connect providers and choose models.
      </p>
      <div className="flex flex-col items-start gap-1 sm:items-end">
        <Button size="sm" onClick={resume} disabled={progress.isPending}>
          Resume setup
        </Button>
        {progress.isError && (
          <p role="alert" className="text-xs text-destructive">
            {progress.error.message}
          </p>
        )}
      </div>
    </div>
  )
}
