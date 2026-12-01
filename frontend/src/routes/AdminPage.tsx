import { useAuthStore } from "@/lib/store/auth"
import { AdminUserTable } from "@/components/admin/AdminUserTable"
import { AdminModelTable } from "@/components/admin/AdminModelTable"
import { AdminProviders } from "@/components/admin/AdminProviders"
import { ResumeSetupBanner } from "@/components/admin/ResumeSetupBanner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ShieldCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useNavigate } from "react-router"

export default function AdminPage() {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)

  if (!user?.is_admin) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-4">
        <ShieldCheck size={48} className="text-muted-foreground" />
        <p className="font-mono text-sm text-muted-foreground">
          restricted to administrators
        </p>
        <Button variant="outline" onClick={() => navigate("/assistants")}>
          go back
        </Button>
      </div>
    )
  }

  return (
    <div className="p-4 sm:p-8 max-w-6xl w-full">
      <div className="flex items-center gap-2 mb-6">
        <ShieldCheck size={20} style={{ color: "#2a9d8f" }} />
        <h1 className="text-xl font-mono font-semibold" style={{ color: "#2a9d8f" }}>
          admin
        </h1>
      </div>
      <ResumeSetupBanner />
      <Tabs defaultValue="users">
        <TabsList className="mb-6">
          <TabsTrigger value="users" className="font-mono text-xs">
            users
          </TabsTrigger>
          <TabsTrigger value="models" className="font-mono text-xs">
            models
          </TabsTrigger>
          <TabsTrigger value="providers" className="font-mono text-xs">
            providers
          </TabsTrigger>
        </TabsList>
        <TabsContent value="users">
          <AdminUserTable />
        </TabsContent>
        <TabsContent value="models">
          <AdminModelTable />
        </TabsContent>
        <TabsContent value="providers">
          <AdminProviders />
        </TabsContent>
      </Tabs>
    </div>
  )
}
