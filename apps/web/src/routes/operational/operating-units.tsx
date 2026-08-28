import { OperatingUnitsHelpDialog } from '@/components/operational/OperatingUnitsHelpDialog'
import {
  OPERATING_UNIT_LIST_SUBTITLE,
  operatingUnitHelpVariant,
} from '@/components/operational/operatingUnitHelp'
import { OperationalOperatingUnitsList } from '@/components/operational/OperationalOperatingUnitsList'
import { useSessionQuery } from '@/hooks/useSession'
import { isOperatorSession } from '@/lib/platformAdmin'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'

export default function OperationalOperatingUnitsRoute() {
  const { data: session, isLoading } = useSessionQuery()
  const principal = session?.principal

  if (isLoading || session == null || principal == null) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  const variant = operatingUnitHelpVariant({
    isPracticeGroup: principal.isPracticeGroup,
    orgType: principal.orgType,
  })

  return (
    <div className="w-full space-y-6">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">Operating units</h1>
          <OperatingUnitsHelpDialog
            variant={variant}
            showOperatorDocsLink={isOperatorSession(principal, session.impersonation)}
          />
        </div>
        <p className="text-muted-foreground text-sm">{OPERATING_UNIT_LIST_SUBTITLE[variant]}</p>
      </div>
      <OperationalOperatingUnitsList
        variant={variant}
        isPracticeGroup={variant === 'practiceGroup'}
      />
    </div>
  )
}
