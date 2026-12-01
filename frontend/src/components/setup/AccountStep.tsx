import { useState } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { useQueryClient } from "@tanstack/react-query"
import { Button } from "@/components/ui/button"
import { PasswordField } from "@/components/auth/PasswordField"
import { TextField } from "@/components/forms/TextField"
import { apiRegister, login } from "@/lib/api/auth"
import { SETUP_STATUS_KEY } from "@/lib/hooks/useSetup"
import { passwordWithConfirmation } from "@/lib/validation/password"

const schema = z
  .object({
    name: z.string().trim().min(1, "Name is required"),
    email: z.string().email("Enter a valid email"),
  })
  .and(passwordWithConfirmation())

type FormData = z.infer<typeof schema>

export function AccountStep() {
  const queryClient = useQueryClient()
  const [serverError, setServerError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema) })

  async function onSubmit(data: FormData) {
    setServerError(null)
    try {
      await apiRegister({ name: data.name, email: data.email, password: data.password })
      await login(data.email, data.password)
      await queryClient.invalidateQueries({ queryKey: SETUP_STATUS_KEY })
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "Could not create the account")
    }
  }

  return (
    <section aria-labelledby="account-heading" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="account-heading" className="text-lg font-semibold">
          Create your account
        </h2>
        <p className="text-sm text-muted-foreground">This will be the administrator account.</p>
      </div>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
        <TextField
          id="name"
          label="Name"
          autoComplete="name"
          error={errors.name?.message}
          {...register("name")}
        />
        <TextField
          id="email"
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register("email")}
        />
        <PasswordField
          id="password"
          label="Password"
          autoComplete="new-password"
          hint="At least 12 characters."
          error={errors.password?.message}
          {...register("password")}
        />
        <PasswordField
          id="confirmPassword"
          label="Confirm password"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          {...register("confirmPassword")}
        />
        {serverError && (
          <p role="alert" className="text-sm text-destructive">
            {serverError}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? "Creating…" : "Create account"}
        </Button>
      </form>
    </section>
  )
}
