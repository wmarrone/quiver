import { OrgAdminNav } from '@/components/orgAdmin/OrgAdminNav'
import { useApiClient } from '@/providers/ApiClientProvider'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Separator } from '@quiver/core-ui/components/ui/separator'
import { useQueryClient } from '@tanstack/react-query'
import { Outlet } from 'react-router-dom'

export function OrgAdminLayout() {
  const client = useApiClient()
  const qc = useQueryClient()

  async function onLogout() {
    await client.auth.logout()
    await qc.invalidateQueries({ queryKey: ['session'] })
  }

  return (
    <div className="bg-background flex min-h-screen">
      <aside className="border-border flex w-56 shrink-0 flex-col border-r">
        <div className="flex items-center justify-between gap-2 p-4">
          <span className="text-sm font-semibold">Organization</span>
        </div>
        <Separator />
        <OrgAdminNav />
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
