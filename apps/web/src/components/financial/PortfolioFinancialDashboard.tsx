import { useActiveOrgName } from '@/hooks/useActiveOrgName'
import { useSessionQuery } from '@/hooks/useSession'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'

export function PortfolioFinancialDashboard() {
  const { data: session, isLoading } = useSessionQuery()
  const principal = session?.principal
  const orgName = useActiveOrgName()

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
        <h1 className="text-2xl font-semibold tracking-tight">Portfolio financial dashboard</h1>
        <p className="text-muted-foreground text-sm">Organization: {orgName}</p>
      </div>
      <p className="text-muted-foreground text-sm">
        Portfolio rollup financial dashboard is coming soon.
      </p>
    </div>
  )
}
