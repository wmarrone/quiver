import { LocationEhrHelpDialog } from '@/components/operational/LocationEhrHelpDialog'
import { OperationalLocationsDashboard } from '@/components/operational/OperationalLocationsDashboard'
import { useSessionQuery } from '@/hooks/useSession'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'

export default function OperationalLocationsRoute() {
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

  const singlePractice = (principal.operationalScopeOrgCount ?? 1) === 1

  return (
    <div className="flex h-[calc(100svh-var(--header-height)-3rem)] min-h-0 w-full flex-col gap-4">
      <div className="shrink-0 space-y-1">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">Locations</h1>
          <LocationEhrHelpDialog />
        </div>
        <p className="text-muted-foreground text-sm">
          {singlePractice
            ? 'Physical locations for facilities, leases, licenses, and equipment.'
            : 'Physical locations across your portfolio for facilities, leases, licenses, and equipment.'}
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        {/*
          Do not prefill owner from principal.orgSlug — for a Network with one
          portfolio practice that slug is the Network, not the practice.
          OwnerPracticePicker lock-sets the reachable practice slug from ops-scope.
        */}
        <OperationalLocationsDashboard hideOwnerLink={singlePractice} />
      </div>
    </div>
  )
}
