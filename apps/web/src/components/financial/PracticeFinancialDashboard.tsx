import { ManagerDashboardPlaceholder } from '@/components/financial/practice/ManagerDashboardPlaceholder'
import { PccDashboardPlaceholder } from '@/components/financial/practice/PccDashboardPlaceholder'
import { ProviderDashboardPlaceholder } from '@/components/financial/practice/ProviderDashboardPlaceholder'
import { useSessionQuery } from '@/hooks/useSession'
import { resolvePracticeDashboardPersona } from '@/lib/financial/practiceDashboardPersona'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'

export function PracticeFinancialDashboard() {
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

  const persona = resolvePracticeDashboardPersona(principal)
  const orgLabel = principal.orgSlug

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Financial dashboard</h1>
        <p className="text-muted-foreground text-sm">Organization: {orgLabel}</p>
      </div>
      {persona === 'manager' && <ManagerDashboardPlaceholder />}
      {persona === 'provider' && <ProviderDashboardPlaceholder />}
      {persona === 'pcc' && <PccDashboardPlaceholder />}
    </div>
  )
}
