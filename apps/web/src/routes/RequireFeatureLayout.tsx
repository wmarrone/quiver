import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { canAccessFeature } from '@/lib/featureAccess'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import type { FeatureKey } from '@quiver/types'
import { Outlet } from 'react-router-dom'

type RequireFeatureLayoutProps = {
  feature: FeatureKey
  /** When true, a missing grant looks like a missing page (flag-off hide). */
  notFoundWhenDenied?: boolean
}

export function RequireFeatureLayout({
  feature,
  notFoundWhenDenied = false,
}: RequireFeatureLayoutProps) {
  const q = useFeatureAccessQuery()

  if (q.isLoading || q.data == null) {
    return (
      <div className="flex min-h-[40vh] flex-col gap-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }
  if (q.isError || !canAccessFeature(q.data, feature)) {
    if (notFoundWhenDenied) {
      return (
        <div className="w-full space-y-2 py-12">
          <h1 className="text-xl font-semibold">Not found</h1>
          <p className="text-muted-foreground text-sm">This page does not exist.</p>
        </div>
      )
    }
    return (
      <div className="w-full space-y-2 py-12">
        <h1 className="text-xl font-semibold">Access denied</h1>
        <p className="text-muted-foreground text-sm">
          You do not have access to this area for the current organization context.
        </p>
      </div>
    )
  }
  return <Outlet />
}
