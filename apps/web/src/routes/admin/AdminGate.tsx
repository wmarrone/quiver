import { useSessionQuery } from '@/hooks/useSession'
import { isOperatorSession } from '@/lib/platformAdmin'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Outlet } from 'react-router-dom'

export function AdminGate() {
  const s = useSessionQuery()
  if (s.isLoading || s.data == null) {
    return (
      <div className="flex min-h-[40vh] flex-col gap-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }
  if (s.isError || !isOperatorSession(s.data.principal, s.data.impersonation)) {
    return (
      <div className="w-full space-y-2 py-12">
        <h1 className="text-xl font-semibold">Access denied</h1>
        <p className="text-muted-foreground text-sm">
          Platform administration requires a platform operator session (not impersonating).
        </p>
      </div>
    )
  }
  return <Outlet />
}
