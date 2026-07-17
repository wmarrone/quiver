import { useSessionQuery } from '@/hooks/useSession'
import { isPlatformStaff } from '@/lib/platformAdmin'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Outlet } from 'react-router-dom'

/**
 * Restricts nested routes to platform-org (Quiver staff) users. Unlike the admin
 * gate, this stays open while the platform user is impersonating another org,
 * because it checks the actor's home org type rather than the effective session.
 */
export function RequirePlatformStaffLayout() {
  const s = useSessionQuery()

  if (s.isLoading || s.data == null) {
    return (
      <div className="flex min-h-[40vh] flex-col gap-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }
  if (s.isError || !isPlatformStaff(s.data.principal)) {
    return (
      <div className="w-full space-y-2 py-12">
        <h1 className="text-xl font-semibold">Access denied</h1>
        <p className="text-muted-foreground text-sm">
          This area is only available to platform staff.
        </p>
      </div>
    )
  }
  return <Outlet />
}
