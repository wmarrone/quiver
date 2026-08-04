import { OpsLicenseList } from '@/components/operational/OpsLicenseList'
import { useActiveOrgName } from '@/hooks/useActiveOrgName'
import { useSessionQuery } from '@/hooks/useSession'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'

export default function LicensesRoute() {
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
        <h1 className="text-2xl font-semibold tracking-tight">Licenses</h1>
        <p className="text-muted-foreground text-sm">
          Business operating permits, sales-tax registrations, occupancy certificates, and related
          licenses. Organization: {orgName}
        </p>
      </div>
      <OpsLicenseList />
    </div>
  )
}
