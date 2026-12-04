import { useState } from 'react'
import {
  UNMATCHED_INTAKE_BANNER,
  UNMATCHED_MISSING_PATIENT_ID_HINT,
  UNMATCHED_REASON_LABELS,
  UNMATCHED_RETRY_EXPIRED_HINT,
} from '@quiver/types'
import { useUnmatchedIntakes } from '@/hooks/useUnmatchedIntakes'
import { formatDateTime } from '@/lib/format'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'

export function formatWaitingDuration(originalSubmittedAt: string, nowMs = Date.now()): string {
  const submittedMs = Date.parse(originalSubmittedAt)
  if (!Number.isFinite(submittedMs)) return 'Waiting —'
  const diffMinutes = Math.max(0, Math.floor((nowMs - submittedMs) / 60_000))
  if (diffMinutes < 60) {
    return diffMinutes <= 1 ? 'Waiting <1m' : `Waiting ${diffMinutes}m`
  }
  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 48) {
    return `Waiting ${diffHours}h`
  }
  const diffDays = Math.floor(diffHours / 24)
  return `Waiting ${diffDays}d`
}

export function UnmatchedIntakePage({ nowMs }: { nowMs?: number }) {
  const [page, setPage] = useState(1)
  const limit = 25
  const query = useUnmatchedIntakes({
    page,
    limit,
    sort: 'originalSubmittedAt',
    order: 'asc',
  })

  const data = query.data
  const totalPages =
    data != null && data.pageSize > 0 ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  return (
    <Card aria-label="Unmatched intake">
      <CardHeader className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle asChild>
            <h1>Unmatched intake</h1>
          </CardTitle>
          <Badge variant="outline">View only</Badge>
        </div>
        <p className="bg-muted/50 text-muted-foreground rounded-md border px-3 py-2 text-sm">
          {UNMATCHED_INTAKE_BANNER}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {query.isLoading ? (
          <div className="flex flex-col gap-2" aria-label="Loading unmatched intake">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : query.isError ? (
          <div
            className="border-destructive/40 bg-destructive/10 flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm"
            role="alert"
          >
            <span className="text-destructive">Unable to load unmatched intakes.</span>
            <Button type="button" variant="outline" size="sm" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </div>
        ) : data == null || data.status === 'not_connected' ? (
          <p className="text-muted-foreground text-sm">Intake not connected</p>
        ) : data.items.length === 0 ? (
          <p className="text-muted-foreground text-sm">No unmatched intakes</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="text-muted-foreground border-b text-xs uppercase">
                    <th className="py-2 pr-4 font-medium">Submitted name</th>
                    <th className="py-2 pr-4 font-medium">Submitted date</th>
                    <th className="py-2 pr-4 font-medium">Waiting time</th>
                    <th className="py-2 pr-4 font-medium">Reason</th>
                    <th className="py-2 pr-4 font-medium">Suno submission ID</th>
                    <th className="py-2 font-medium">Suno patient ID</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.items.map((row) => {
                    const wasRevisedInSuno =
                      row.snapshotVersion > 1 || row.submittedAt !== row.originalSubmittedAt
                    return (
                      <tr key={row.snapshotSlug} className="align-top">
                        <td className="py-3 pr-4">
                          <div className="font-medium">{row.submittedName ?? '—'}</div>
                          {row.submittedEmail != null && row.submittedEmail.length > 0 ? (
                            <div className="text-muted-foreground text-xs">
                              {row.submittedEmail}
                            </div>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap py-3 pr-4">
                          <div>{formatDateTime(row.originalSubmittedAt)}</div>
                          {wasRevisedInSuno ? (
                            <div className="text-muted-foreground mt-0.5 text-xs">
                              Updated in Suno {formatDateTime(row.submittedAt)}
                            </div>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap py-3 pr-4">
                          {formatWaitingDuration(row.originalSubmittedAt, nowMs)}
                        </td>
                        <td className="py-3 pr-4">
                          <div className="font-medium">
                            {UNMATCHED_REASON_LABELS[row.unmatchedReason]}
                          </div>
                          {row.unmatchedReason === 'missing_patient_id' ? (
                            <p className="text-muted-foreground mt-1 text-xs">
                              {UNMATCHED_MISSING_PATIENT_ID_HINT}
                            </p>
                          ) : null}
                          {row.retryExpired ? (
                            <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
                              {UNMATCHED_RETRY_EXPIRED_HINT}
                            </p>
                          ) : null}
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs">{row.sunoSubmissionId}</td>
                        <td className="py-3 font-mono text-xs">{row.sunoPatientId ?? '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {totalPages > 1 ? (
              <div className="flex items-center justify-between border-t pt-3 text-sm">
                <span className="text-muted-foreground">
                  Page {data.page} of {totalPages} ({data.total} total)
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}
