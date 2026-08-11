import { OrgExternalCredentialsView } from '@/components/operational/OrgExternalCredentialsView'
import { useActiveOrgName } from '@/hooks/useActiveOrgName'
import { useSessionQuery } from '@/hooks/useSession'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'

export default function ExternalCredentialsRoute() {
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
        <h1 className="text-2xl font-semibold tracking-tight">External credentials</h1>
        <p className="text-muted-foreground text-sm">
          Portal usernames and passwords for {orgName}. Add a credential here or from a vendor,
          location, equipment, contract, license, or practice profile.
        </p>
      </div>
      <OrgExternalCredentialsView />
    </div>
  )
}
