import { ApiError } from '@quiver/api-client'
import {
  COHORT_RECOMPUTE_CONFLICT,
  COHORT_RECOMPUTE_FAILED,
  COHORT_RECOMPUTE_QUEUED,
  COHORT_RECOMPUTE_RUNNING,
  useRecomputeRptPatientCohortsMutation,
  useRptPatientCohortRebuildRangeQuery,
  useRptPatientCohortStatusQuery,
} from '@/hooks/useRptPatientCohorts'
import { formatDateTime } from '@/lib/format'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const

function formatMonthLabel(year: number, month: number): string {
  return `${MONTH_LABELS[month - 1] ?? month} ${year}`
}

function formatComputedAt(value: string | null): string {
  if (value == null) {
    return 'Not computed'
  }
  const formatted = formatDateTime(value, { dateStyle: 'medium', timeStyle: 'short' })
  return formatted === '—' ? 'Not computed' : formatted
}

export function RptPatientCohortRefreshCard({
  onRefreshSucceeded,
}: {
  onRefreshSucceeded?: (range: { from: string; to: string } | 'earliest') => void
} = {}) {
  const rebuildRangeQuery = useRptPatientCohortRebuildRangeQuery()
  const defaultRange = rebuildRangeQuery.data

  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [appliedRange, setAppliedRange] = useState<{ from: string; to: string } | null>(null)

  useEffect(() => {
    if (defaultRange == null) {
      return
    }
    setFrom(defaultRange.from)
    setTo(defaultRange.to)
    setAppliedRange({ from: defaultRange.from, to: defaultRange.to })
  }, [defaultRange])

  const statusQuery = useRptPatientCohortStatusQuery(appliedRange ?? { from: '', to: '' }, {
    enabled: appliedRange != null,
  })
  const recompute = useRecomputeRptPatientCohortsMutation()

  const summary = useMemo(() => {
    const months = statusQuery.data?.months ?? []
    const materializedCount = months.filter((month) => month.computedAt != null).length
    const newPatientTotal = months.reduce((sum, month) => sum + month.newPatientCount, 0)
    const repurchaseTotal = months.reduce((sum, month) => sum + month.repurchaseCount, 0)
    return { materializedCount, newPatientTotal, repurchaseTotal, monthCount: months.length }
  }, [statusQuery.data?.months])

  function toastHttpFailure(err: unknown): void {
    if (err instanceof ApiError && err.status === 409) {
      toast.error(COHORT_RECOMPUTE_CONFLICT)
      return
    }
    toast.error(COHORT_RECOMPUTE_FAILED)
  }

  async function handleRefresh(range: { from: string; to: string }) {
    setAppliedRange(range)
    try {
      const result = await recompute.run({ from: range.from, to: range.to }, (next) => {
        if (next === 'pending') toast(COHORT_RECOMPUTE_QUEUED)
      })
      if (result === 'stopped') return
      if (result === 'succeeded') {
        toast.success('Patient cohort data refreshed')
        onRefreshSucceeded?.(range)
        return
      }
      toast.error(COHORT_RECOMPUTE_FAILED)
    } catch (err) {
      toastHttpFailure(err)
    }
  }

  const rangeDescription =
    defaultRange?.earliestDataMonth != null
      ? `Rebuilds from ${defaultRange.earliestDataMonth} (earliest hearing-test data) through ${defaultRange.to}.`
      : 'No hearing-test data found yet; refresh will only materialize the current month once data exists.'

  return (
    <Card>
      <CardHeader>
        <CardTitle>Patient cohort cache</CardTitle>
        <CardDescription>
          VCP metrics such as new patient count, repurchase opportunities, and tested-not-sold use
          cached monthly cohort membership. Refresh after changing appointment type mappings so
          historical months reflect the updated test and test-and-fit types. {rangeDescription}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {rebuildRangeQuery.isLoading ? (
          <Skeleton className="h-10 w-full max-w-xl" />
        ) : (
          <div className="flex flex-wrap items-end gap-4">
            <div className="grid gap-2">
              <Label htmlFor="cohort-from">From</Label>
              <Input
                id="cohort-from"
                type="month"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
                className="w-44"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="cohort-to">To</Label>
              <Input
                id="cohort-to"
                type="month"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                className="w-44"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={statusQuery.isFetching || from.length === 0 || to.length === 0}
              onClick={() => setAppliedRange({ from, to })}
            >
              Load status
            </Button>
            <Button
              type="button"
              disabled={recompute.busy || from.length === 0 || to.length === 0}
              onClick={() => void handleRefresh({ from, to })}
            >
              {recompute.busy ? (
                <>
                  <Spinner className="mr-2 size-4" />
                  Refreshing…
                </>
              ) : (
                'Refresh cohort data'
              )}
            </Button>
          </div>
        )}

        {recompute.phase === 'pending' ? (
          <p className="text-sm">{COHORT_RECOMPUTE_QUEUED}</p>
        ) : null}
        {recompute.phase === 'running' ? (
          <p className="text-sm">{COHORT_RECOMPUTE_RUNNING}</p>
        ) : null}

        {statusQuery.isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : statusQuery.isError ? (
          <p className="text-destructive text-sm" role="alert">
            Failed to load cohort status.
          </p>
        ) : appliedRange == null ? (
          <p className="text-muted-foreground text-sm">Loading rebuild range…</p>
        ) : (
          <>
            <p className="text-muted-foreground text-sm">
              {summary.materializedCount} of {summary.monthCount} months materialized in range;{' '}
              {summary.newPatientTotal} new patient and {summary.repurchaseTotal} repurchase members
              total.
            </p>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Month</TableHead>
                    <TableHead>Last computed</TableHead>
                    <TableHead className="text-right">New patient</TableHead>
                    <TableHead className="text-right">Repurchase</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(statusQuery.data?.months ?? []).map((month) => (
                    <TableRow key={`${month.year}-${month.month}`}>
                      <TableCell>{formatMonthLabel(month.year, month.month)}</TableCell>
                      <TableCell className="text-muted-foreground text-sm">
                        {formatComputedAt(month.computedAt)}
                      </TableCell>
                      <TableCell className="text-right">{month.newPatientCount}</TableCell>
                      <TableCell className="text-right">{month.repurchaseCount}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}

export function usePatientCohortFullRefresh(opts?: {
  onRefreshSucceeded?: (range: 'earliest') => void
}) {
  const recompute = useRecomputeRptPatientCohortsMutation()
  const rebuildRangeQuery = useRptPatientCohortRebuildRangeQuery()

  async function refreshFromEarliestData(): Promise<boolean> {
    try {
      const result = await recompute.run({}, (next) => {
        if (next === 'pending') toast(COHORT_RECOMPUTE_QUEUED)
      })
      if (result === 'stopped') return false
      if (result !== 'succeeded') {
        toast.error(COHORT_RECOMPUTE_FAILED)
        return false
      }
      const range = rebuildRangeQuery.data
      toast.success(
        range?.earliestDataMonth != null
          ? `Patient cohort data refreshed from ${range.earliestDataMonth} through ${range.to}`
          : 'Patient cohort data refreshed',
      )
      opts?.onRefreshSucceeded?.('earliest')
      return true
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        toast.error(COHORT_RECOMPUTE_CONFLICT)
      } else {
        toast.error(COHORT_RECOMPUTE_FAILED)
      }
      return false
    }
  }

  return {
    refreshFromEarliestData,
    isPending: recompute.busy,
    rebuildRange: rebuildRangeQuery.data,
  }
}
