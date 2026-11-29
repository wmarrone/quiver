import { SCREEN_REGISTRY } from '@quiver/care-presenter'
import type { CarePresenterEndReason, CarePresenterSessionRecord } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { QueryError } from '@/components/common/QueryError'
import { formatDateTime } from '@/lib/format'
import { usePresenterSessions } from './usePresenterSessions'

const END_REASON_LABELS: Record<CarePresenterEndReason, string> = {
  provider_end: 'Ended by the provider',
  provider_close: 'Display closed by the provider',
  wall_closed: 'Display window closed',
  visit_change: 'Visit changed',
  patient_change: 'Patient changed',
  logout: 'Signed out',
  org_switch: 'Organization changed',
  acting_as_change: 'Acting-as changed',
  session_expired: 'Sign-in expired',
  paired_idle_timeout: 'Nothing shown for 15 minutes',
  inactivity_timeout: 'No activity for 60 minutes',
  disconnect_timeout: 'Display lost for 5 minutes',
  pairing_timeout: 'Display never connected',
  unplanned_close: 'Provider window closed unexpectedly',
  superseded: 'Replaced by a newer session',
  unknown: 'Ended without a signal',
}

function endReasonLabel(reason: CarePresenterEndReason | null): string {
  return reason == null ? '' : END_REASON_LABELS[reason]
}

function durationLabel(seconds: number | null): string {
  if (seconds == null) return 'on now'
  if (seconds < 60) return `${seconds} s`
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`
}

function screenLabel(key: string): { label: string; retired: boolean } {
  const found = SCREEN_REGISTRY.find((screen) => screen.key === key)
  return found == null ? { label: key, retired: true } : { label: found.name, retired: false }
}

function SessionRow({ record }: { record: CarePresenterSessionRecord }) {
  const { session, screens } = record
  return (
    <li className="flex flex-col gap-2 rounded-md border p-3" data-testid="presenter-session-row">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{formatDateTime(session.startedAt)}</span>
        <span className="text-muted-foreground">
          {session.actingAs != null
            ? `with ${session.presenter.displayName}, acting as ${session.actingAs.displayName}`
            : `with ${session.presenter.displayName}`}
        </span>
        <Badge variant={session.status === 'ended' ? 'secondary' : 'success'}>
          {session.status === 'ended'
            ? 'Ended'
            : session.status === 'suspended'
              ? 'Paused'
              : 'Live'}
        </Badge>
        {session.endReason != null ? (
          <span className="text-muted-foreground text-xs">{endReasonLabel(session.endReason)}</span>
        ) : null}
      </div>
      {screens.length === 0 ? (
        <p className="text-muted-foreground text-sm">No screens were shown.</p>
      ) : (
        <ol className="flex flex-col gap-1 text-sm">
          {screens.map((s) => {
            const named = screenLabel(s.screenKey)
            return (
              <li key={s.seq} className="flex flex-wrap items-center gap-2">
                <span>{named.label}</span>
                {named.retired ? <Badge variant="outline">Retired</Badge> : null}
                {s.isTestScreen ? <Badge variant="outline">Test</Badge> : null}
                {s.readiness === 'not_applicable' ? (
                  <Badge variant="secondary">Not applicable</Badge>
                ) : null}
                {s.readiness === 'not_ready' ? <Badge variant="warning">Not ready</Badge> : null}
                <span className="text-muted-foreground text-xs">
                  {formatDateTime(s.shownAt)} · {durationLabel(s.durationSeconds)}
                </span>
              </li>
            )
          })}
        </ol>
      )}
    </li>
  )
}

/** What was shown on the display, and for how long, for a patient or one visit. */
export function SessionSummary({
  patientSlug,
  visitSlug,
  title = 'Display sessions',
}: {
  patientSlug: string
  visitSlug?: string
  title?: string
}) {
  const query = usePresenterSessions(patientSlug, visitSlug)
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {query.isError ? (
          <QueryError
            message="Could not load display sessions."
            onRetry={() => void query.refetch()}
          />
        ) : query.isLoading || query.data == null ? (
          <div className="flex flex-col gap-2" aria-label="Loading display sessions">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : query.data.items.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            Nothing has been shown on a display for this patient yet.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {query.data.items.map((record) => (
              <SessionRow key={record.session.slug} record={record} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
