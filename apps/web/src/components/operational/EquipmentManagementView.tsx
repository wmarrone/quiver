import { useSessionQuery } from '@/hooks/useSession'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'

export function EquipmentManagementView() {
  const { data: session, isLoading } = useSessionQuery()
  const principal = session?.principal

  if (isLoading || principal == null) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Equipment management</h1>
        <p className="text-muted-foreground text-sm">Organization: {principal.orgSlug}</p>
      </div>
      <p className="text-muted-foreground text-sm">
        Track audiology and related equipment, including financial history, calibration, and
        certification — coming soon.
      </p>
    </div>
  )
}
