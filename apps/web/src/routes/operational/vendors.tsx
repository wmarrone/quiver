import { VendorList } from '@/components/operational/VendorList'
import { useSessionQuery } from '@/hooks/useSession'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'

export default function VendorsRoute() {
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
        <h1 className="text-2xl font-semibold tracking-tight">Vendors</h1>
        <p className="text-muted-foreground text-sm">
          Companies used on facility contracts and related operational records. Organization:{' '}
          {principal.orgSlug}
        </p>
      </div>
      <VendorList />
    </div>
  )
}
