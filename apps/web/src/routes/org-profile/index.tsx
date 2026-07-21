import { OrgProfileForm } from '@/components/operational/OrgProfileForm'
import { DocumentsPanel } from '@/components/operational/DocumentsPanel'
import { useSessionQuery } from '@/hooks/useSession'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'

export default function PracticeProfileRoute() {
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
        <h1 className="text-2xl font-semibold tracking-tight">Practice profile</h1>
        <p className="text-muted-foreground text-sm">
          Legal names, tax ID, HQ address, and owner contacts for this practice. Organization:{' '}
          {principal.orgSlug}
        </p>
      </div>
      <OrgProfileForm />
      <DocumentsPanel
        inline
        hostType="org"
        hostSlug={principal.orgSlug}
        hostLabel={principal.orgSlug}
      />
    </div>
  )
}
