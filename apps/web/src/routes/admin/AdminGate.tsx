import { isPlatformAdmin } from '@/lib/platformAdmin'
import { useSessionQuery } from '@/hooks/useSession'
import { Outlet } from 'react-router-dom'

export function AdminGate() {
  const { data: principal } = useSessionQuery()
  if (!isPlatformAdmin(principal ?? undefined)) {
    return (
      <div className="mx-auto max-w-lg space-y-2 py-12">
        <h1 className="text-xl font-semibold">Access denied</h1>
        <p className="text-muted-foreground text-sm">
          Platform administration requires an administrator account in the platform organization.
        </p>
      </div>
    )
  }
  return <Outlet />
}
