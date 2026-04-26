import { AdminNav } from '@/components/admin/AdminNav'
import { isPlatformAdmin } from '@/lib/platformAdmin'
import { useSessionQuery } from '@/hooks/useSession'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Separator } from '@quiver/core-ui/components/ui/separator'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Outlet } from 'react-router-dom'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useQueryClient } from '@tanstack/react-query'

export function AdminLayout() {
  const { data: principal, isLoading } = useSessionQuery()
  const client = useApiClient()
  const qc = useQueryClient()

  if (isLoading) {
    return (
      <div className="flex min-h-screen flex-col gap-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full max-w-4xl" />
      </div>
    )
  }

  const showAdminNav = isPlatformAdmin(principal ?? undefined)

  async function onLogout() {
    await client.auth.logout()
    await qc.invalidateQueries({ queryKey: ['session'] })
  }

  return (
    <div className="bg-background flex min-h-screen">
      <aside className="border-border flex w-56 shrink-0 flex-col border-r">
        <div className="flex items-center justify-between gap-2 p-4">
          <span className="text-sm font-semibold">Platform admin</span>
        </div>
        <Separator />
        {showAdminNav ? <AdminNav /> : null}
        {!showAdminNav ? (
          <p className="text-muted-foreground p-4 text-sm">
            Admin navigation is available to platform administrators only.
          </p>
        ) : null}
        <div className="mt-auto p-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full"
            onClick={() => void onLogout()}
          >
            Sign out
          </Button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-6">
        <Outlet />
      </main>
    </div>
  )
}
