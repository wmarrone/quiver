import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { canAccessApp } from '@/lib/featureAccess'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { PLATFORM_ADMIN_APP_KEY } from '@quiver/types'
import { Outlet } from 'react-router-dom'

export function AdminGate() {
  const q = useFeatureAccessQuery()
  if (q.isLoading || q.data == null) {
    return (
      <div className="flex min-h-[40vh] flex-col gap-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }
  if (q.isError || !canAccessApp(q.data, PLATFORM_ADMIN_APP_KEY)) {
    return (
      <div className="w-full space-y-2 py-12">
        <h1 className="text-xl font-semibold">Access denied</h1>
        <p className="text-muted-foreground text-sm">
          Platform administration requires access to the Platform admin application for your
          account.
        </p>
      </div>
    )
  }
  return <Outlet />
}
