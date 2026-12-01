import { Check } from "lucide-react"
import { cn } from "@/lib/utils"
import type { OnboardingStep } from "@/lib/types"

export const WIZARD_STEPS: { step: OnboardingStep; label: string }[] = [
  { step: "account", label: "Account" },
  { step: "providers", label: "Providers" },
  { step: "models", label: "Models" },
  { step: "assistant", label: "First assistant" },
]

export function StepIndicator({ current }: { current: OnboardingStep }) {
  const index = WIZARD_STEPS.findIndex((s) => s.step === current)
  const currentIndex = index === -1 ? WIZARD_STEPS.length : index
  return (
    <nav aria-label="Setup progress">
      <ol className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        {WIZARD_STEPS.map(({ step, label }, i) => {
          const done = i < currentIndex
          const active = i === currentIndex
          return (
            <li
              key={step}
              aria-current={active ? "step" : undefined}
              className={cn(
                "flex items-center gap-1.5",
                active ? "font-medium text-foreground" : "text-muted-foreground",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-5 items-center justify-center rounded-full border text-xs",
                  active && "border-primary bg-primary text-primary-foreground",
                  done && "border-primary text-primary",
                )}
              >
                {done ? <Check size={12} /> : i + 1}
              </span>
              {label}
              {done && <span className="sr-only">(done)</span>}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
