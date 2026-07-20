import { useSessionQuery } from '@/hooks/useSession'
import { OrgProfileForm } from '@/components/operational/OrgProfileForm'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'

export function FacilitiesManagementView() {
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
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Facilities management</h1>
        <p className="text-muted-foreground text-sm">Organization: {principal.orgSlug}</p>
      </div>
      <div className="space-y-2">
        <h2 className="text-lg font-medium tracking-tight">Practice operational profile</h2>
        <p className="text-muted-foreground text-sm">
          Legal names, tax ID, HQ address, and owner contacts for this practice.
        </p>
      </div>
      <OrgProfileForm />
    </div>
  )
}
