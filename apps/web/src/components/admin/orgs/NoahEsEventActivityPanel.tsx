import type {
  NoahEsActivityCollapse,
  NoahEsActivityNotice,
  NoahEsActivitySummary,
  NoahEsActivityWindow,
} from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

const WINDOWS: Array<{ id: NoahEsActivityWindow; label: string }> = [
  { id: '1d', label: '24 hours' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
]

export function NoahEsEventActivityPanel({
  loading,
  error,
  window,
  onWindow,
  summary,
  collapses,
  notices,
  hasMore,
  loadingMore,
  onMore,
  canOpenChart,
  practiceSlug,
}: {
  loading: boolean
  error: boolean
  window: NoahEsActivityWindow
  onWindow: (window: NoahEsActivityWindow) => void
  summary: NoahEsActivitySummary | null
  collapses: NoahEsActivityCollapse[]
  notices: NoahEsActivityNotice[]
  hasMore: boolean
  loadingMore: boolean
  onMore: () => void
  canOpenChart: boolean
  practiceSlug: string
}): ReactNode {
  if (loading) {
    return (
      <div className="w-full space-y-4" aria-busy="true">
        <p>Loading webhook history</p>
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }
  if (error || summary == null) {
    return <p>Webhook history could not be loaded.</p>
  }
  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap gap-2" role="group" aria-label="History window">
        {WINDOWS.map((choice) => (
          <Button
            key={choice.id}
            type="button"
            variant={choice.id === window ? 'default' : 'outline'}
            aria-pressed={choice.id === window}
            onClick={() => {
              onWindow(choice.id)
            }}
          >
            {choice.label}
          </Button>
        ))}
      </div>
      <dl
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        data-testid="noah-es-activity-summary"
      >
        <SummaryItem label="Patients added" value={String(summary.patientsAdded)} />
        <SummaryItem label="Charts refreshed" value={String(summary.chartsRefreshed)} />
        <SummaryItem
          label="Sessions first stored from a notice"
          value={String(summary.sessionsFirstStored)}
        />
        <SummaryItem label="Measure notices" value={String(summary.measureNotices)} />
        <SummaryItem label="Stored, not a measure" value={String(summary.captureOnlyNotices)} />
        <SummaryItem label="Folded into a harvest" value={String(summary.collapsedNotices)} />
        <SummaryItem label="Ignored as our own write" value={String(summary.selfEchoNotices)} />
        <SummaryItem label="Grant refreshes" value={String(summary.grantRefreshes)} />
        <SummaryItem
          label="Still waiting"
          value={String(summary.waiting)}
          detail="Includes notices older than this window. Waiting notices are not in CDR yet."
        />
        <SummaryItem
          label="Failed"
          value={String(summary.failed.reduce((total, row) => total + row.count, 0))}
          detail={
            summary.failed.length === 0
              ? null
              : summary.failed.map((row) => `${row.label} ${row.count}`).join(', ')
          }
        />
      </dl>
      {collapses.length > 0 ? (
        <div className="space-y-2" data-testid="noah-es-activity-collapses">
          <h2 className="text-sm font-medium">Burst harvests</h2>
          <ul className="space-y-1 text-sm">
            {collapses.map((row) => (
              <li key={row.startedAt}>
                {formatWhen(row.startedAt)}. {row.harvest.patientsSeen} patients seen,{' '}
                {row.harvest.measuresWritten} measures written.
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {notices.length === 0 ? (
        <p>No notices in this window.</p>
      ) : (
        <Table accessibleName="Webhook history">
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Notice</TableHead>
              <TableHead>CDR</TableHead>
              <TableHead>Patient</TableHead>
              <TableHead>Detail</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {notices.map((notice, index) => (
              <TableRow key={`${notice.receivedAt}-${index}`}>
                <TableCell>{formatWhen(notice.receivedAt)}</TableCell>
                <TableCell>{notice.kindLabel}</TableCell>
                <TableCell>{notice.label}</TableCell>
                <TableCell>
                  <PatientCell
                    notice={notice}
                    canOpenChart={canOpenChart}
                    practiceSlug={practiceSlug}
                  />
                </TableCell>
                <TableCell>{detailText(notice)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {hasMore ? (
        <Button type="button" variant="outline" onClick={onMore} disabled={loadingMore}>
          {loadingMore ? 'Loading older notices' : 'Older notices'}
        </Button>
      ) : null}
    </div>
  )
}

function SummaryItem({
  label,
  value,
  detail,
}: {
  label: string
  value: string
  detail?: string | null
}): ReactNode {
  return (
    <div className="space-y-1">
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className="text-lg font-medium">{value}</dd>
      {detail != null && detail.length > 0 ? (
        <p className="text-muted-foreground text-sm">{detail}</p>
      ) : null}
    </div>
  )
}

function PatientCell({
  notice,
  canOpenChart,
  practiceSlug,
}: {
  notice: NoahEsActivityNotice
  canOpenChart: boolean
  practiceSlug: string
}): ReactNode {
  if (notice.patient == null) return '—'
  if (!canOpenChart) return notice.patient.displayName
  return (
    <Link
      className="text-primary underline underline-offset-4"
      to={`/admin/orgs/${encodeURIComponent(practiceSlug)}/clinical-review/noah/${encodeURIComponent(notice.patient.slug)}`}
    >
      {notice.patient.displayName}
    </Link>
  )
}

function detailText(notice: NoahEsActivityNotice): string {
  const parts = [
    notice.dataTypeLabel,
    notice.firstSessionFromNotice ? 'First session from a notice' : null,
  ].filter((part) => part != null && part.length > 0)
  return parts.length === 0 ? '—' : parts.join('. ')
}

function formatWhen(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}
