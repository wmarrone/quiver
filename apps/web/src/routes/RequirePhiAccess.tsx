import { useSessionQuery } from '@/hooks/useSession'
import { sessionCanAccessPhi } from '@/lib/phiAccess'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Outlet } from 'react-router-dom'

/**
 * Blocks PHI-bearing route trees when `principal.canAccessPhi` is false
 * (e.g. stakeholder-only cross-org paths). Feature gates remain separate.
 */
export function RequirePhiAccess() {
  const { data, isLoading, isError } = useSessionQuery()

  if (isLoading) {
    return (
      <div className="flex min-h-[40vh] flex-col gap-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (isError || data == null || !sessionCanAccessPhi(data.principal)) {
    return (
      <div className="w-full space-y-2 py-12">
        <h1 className="text-xl font-semibold">Not available in this organization context</h1>
        <p className="text-muted-foreground text-sm">
          Clinical and other PHI-bearing screens are not available for your current access path.
          Financial and aggregate views remain available where permitted.
        </p>
      </div>
    )
  }

  return <Outlet />
}
