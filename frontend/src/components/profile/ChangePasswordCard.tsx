import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { useNavigate } from "react-router"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { changePassword } from "@/lib/api/auth"
import { PasswordField } from "@/components/auth/PasswordField"
import { passwordSchema } from "@/lib/validation/password"

const schema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  })
  .refine((d) => d.newPassword !== d.currentPassword, {
    message: "New password must be different from current",
    path: ["newPassword"],
  })

type FormData = z.infer<typeof schema>

export function ChangePasswordCard() {
  const navigate = useNavigate()
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema) })

  async function onSubmit(data: FormData) {
    try {
      await changePassword(data.currentPassword, data.newPassword)
      toast.success("Password changed. Please sign in again.")
      navigate("/login")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to change password")
    }
  }

  return (
    <Card className="border-border mt-6">
      <CardHeader>
        <CardTitle className="font-mono text-sm">change password</CardTitle>
      </CardHeader>
      <form onSubmit={handleSubmit(onSubmit)}>
        <CardContent className="space-y-4">
          <PasswordField
            id="currentPassword"
            label="Current password"
            autoComplete="current-password"
            error={errors.currentPassword?.message}
            {...register("currentPassword")}
          />
          <PasswordField
            id="newPassword"
            label="New password"
            autoComplete="new-password"
            hint="At least 12 characters."
            error={errors.newPassword?.message}
            {...register("newPassword")}
          />
          <PasswordField
            id="confirmPassword"
            label="Confirm new password"
            autoComplete="new-password"
            error={errors.confirmPassword?.message}
            {...register("confirmPassword")}
          />
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "changing..." : "change password"}
          </Button>
        </CardContent>
      </form>
    </Card>
  )
}
