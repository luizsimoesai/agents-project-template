import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { Link, useNavigate } from "react-router"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { apiRegister } from "@/lib/api/auth"
import { PasswordField } from "@/components/auth/PasswordField"
import { passwordWithConfirmation } from "@/lib/validation/password"

const schema = z
  .object({
    name: z.string().min(1, "Name is required"),
    email: z.string().email("Invalid email"),
  })
  .and(passwordWithConfirmation())

type FormData = z.infer<typeof schema>

export default function SignupPage() {
  const navigate = useNavigate()
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormData>({
    resolver: zodResolver(schema),
  })

  async function onSubmit(data: FormData) {
    try {
      await apiRegister({ name: data.name, email: data.email, password: data.password })
      toast.success("Account created! Please sign in.")
      navigate("/login")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create account")
    }
  }

  return (
    <div className="w-full">
      <Card>
        <CardContent className="p-6 flex flex-col gap-5">
          <div className="flex flex-col items-center gap-1 text-center">
            <h1 className="text-lg font-semibold">Create an account</h1>
            <p className="text-sm text-muted-foreground">Enter your details to get started</p>
          </div>
          <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="name">Name</Label>
              <Input id="name" placeholder="Your name" {...register("name")} />
              {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" placeholder="you@example.com" {...register("email")} />
              {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
            </div>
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
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Creating…" : "Create account"}
            </Button>
          </form>
          <p className="text-center text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link to="/login" className="underline underline-offset-4 hover:text-foreground">
              Sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
