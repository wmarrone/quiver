import { OperationalLocationTagsList } from '@/components/operational/OperationalLocationTagsList'
import { useSessionQuery } from '@/hooks/useSession'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'

export default function OperationalLocationTagsRoute() {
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
    <div className="w-full space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Location tags</h1>
        <p className="text-muted-foreground text-sm">
          Overlapping labels for filtering locations in IWMS and scoping VCP Planner actuals. Tags
          are not reconciling rollups.
        </p>
      </div>
      <OperationalLocationTagsList />
    </div>
  )
}
