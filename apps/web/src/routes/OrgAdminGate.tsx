import { isOrgAdmin } from '@/lib/orgAdmin'
import { useSessionQuery } from '@/hooks/useSession'
import { Outlet } from 'react-router-dom'

export function OrgAdminGate() {
  const { data: principal } = useSessionQuery()
  if (!isOrgAdmin(principal ?? undefined)) {
    return (
      <div className="mx-auto max-w-lg space-y-2 py-12">
        <h1 className="text-xl font-semibold">Access denied</h1>
        <p className="text-muted-foreground text-sm">
          Managing users and locations requires an administrator role in your organization.
        </p>
      </div>
    )
  }
  return <Outlet />
}
