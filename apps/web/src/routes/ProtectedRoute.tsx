import { P02PresenterShowObserver } from '@/features/careWorkspace/P02PresenterShowObserver'
import { StaffPresenterProvider } from '@/features/presenter'
import { useSessionKeepAlive } from '@/hooks/useSessionKeepAlive'
import { useSessionQuery } from '@/hooks/useSession'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Navigate, Outlet, useLocation } from 'react-router-dom'

export function ProtectedRoute() {
  const { data, isLoading, isError } = useSessionQuery()
  const location = useLocation()
  const authenticated = !isLoading && !isError && data != null
  useSessionKeepAlive(authenticated)

  if (isLoading) {
    return (
      <div className="flex min-h-screen flex-col gap-4 p-8">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (isError || data == null) {
    return <Navigate to="/auth/initiate" replace state={{ from: location }} />
  }

  if (
    data.principal.needsOrgSelection === true &&
    !location.pathname.startsWith('/auth/select-org')
  ) {
    const next = `${location.pathname}${location.search}`
    return <Navigate to={`/auth/select-org?next=${encodeURIComponent(next)}`} replace />
  }

  // The patient display session lives above the routes, so it survives navigation (QVR-213).
  return (
    <StaffPresenterProvider>
      <P02PresenterShowObserver />
      <Outlet />
    </StaffPresenterProvider>
  )
}
