import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { useSessionQuery } from '@/hooks/useSession'
import { shellDefaultPath } from '@/shells/buildShellNav'
import { pickShell } from '@/shells/pickShell'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Navigate } from 'react-router-dom'

/** Resolves `/` (and unknown shell routes) to the first nav item the user can access. */
export function HomeRedirect() {
  const { data: session, isLoading: sessionLoading } = useSessionQuery()
  const { data: access, isLoading: accessLoading } = useFeatureAccessQuery({ scope: 'shell' })

  const principal = session?.principal
  const impersonation = session?.impersonation ?? null

  if (sessionLoading || accessLoading || principal == null || access == null) {
    return (
      <div className="flex min-h-[40vh] flex-col gap-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  const shell = pickShell(principal, impersonation)
  const target = shellDefaultPath(shell, principal, access)

  return <Navigate to={target} replace />
}
