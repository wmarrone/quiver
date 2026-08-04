import { VendorContractList } from '@/components/operational/VendorContractList'
import { useActiveOrgName } from '@/hooks/useActiveOrgName'
import { useSessionQuery } from '@/hooks/useSession'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'

export default function ContractsRoute() {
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
    <div className="w-full space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Contracts</h1>
        <p className="text-muted-foreground text-sm">
          Leases, insurance, utilities, HVAC, and other facility service agreements. Organization:{' '}
          {orgName}
        </p>
      </div>
      <VendorContractList />
    </div>
  )
}
