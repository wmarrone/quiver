import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  LICENSE_CRITICAL_DAYS,
  LICENSE_INFO_DAYS,
  LICENSE_WARNING_DAYS,
  type StaffLicenseRenewalsSummary,
} from '@quiver/types'

type LicensureSummaryStripProps = {
  isLoading: boolean
  summary: StaffLicenseRenewalsSummary | undefined
}

export function LicensureSummaryStrip({ isLoading, summary }: LicensureSummaryStripProps) {
  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    )
  }

  if (summary == null) return null

  const cards = [
    {
      label: 'Expired / Overdue',
      value: summary.expiredOrOverdue,
      emphasize: summary.expiredOrOverdue > 0,
    },
    {
      label: `Due in 0–${LICENSE_CRITICAL_DAYS} days`,
      value: summary.dueWithin14Days,
      emphasize: false,
    },
    {
      label: `Due in ${LICENSE_CRITICAL_DAYS + 1}–${LICENSE_WARNING_DAYS} days`,
      value: summary.dueWithin30Days,
      emphasize: false,
    },
    {
      label: `Due in ${LICENSE_WARNING_DAYS + 1}–${LICENSE_INFO_DAYS} days`,
      value: summary.dueWithin90Days,
      emphasize: false,
    },
  ]

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => (
        <Card key={card.label}>
          <CardHeader className="pb-2">
            <CardTitle className="text-muted-foreground text-xs font-medium uppercase tracking-wide">
              {card.label}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div
              className={
                card.emphasize
                  ? 'text-destructive text-2xl font-bold tabular-nums'
                  : 'text-2xl font-bold tabular-nums'
              }
            >
              {card.value}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
