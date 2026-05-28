import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { useSessionQuery } from '@/hooks/useSession'
import { isOperatorSession } from '@/lib/platformAdmin'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import type { FeatureKey } from '@quiver/types'
import { Outlet } from 'react-router-dom'

type RequireFeatureLayoutProps = {
  feature: FeatureKey
  /** Platform operators (non-impersonating) may access without the feature flag. */
  allowOperator?: boolean
}

export function RequireFeatureLayout({
  feature,
  allowOperator = false,
}: RequireFeatureLayoutProps) {
  const q = useFeatureAccessQuery()
  const sessionQuery = useSessionQuery()
  const operatorOk =
    allowOperator &&
    isOperatorSession(sessionQuery.data?.principal, sessionQuery.data?.impersonation ?? null)

  if (q.isLoading || q.data == null || (allowOperator && sessionQuery.isLoading)) {
    return (
      <div className="flex min-h-[40vh] flex-col gap-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }
  if (!operatorOk && (q.isError || !q.data.features.includes(feature))) {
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
