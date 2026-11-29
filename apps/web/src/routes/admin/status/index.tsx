import { usePlatformStatusQuery, useSecurityEventsSummaryQuery } from '@/hooks/useOperatorStatus'
import { formatDateTime } from '@/lib/format'
import {
  SECURITY_EVENTS_WINDOWS,
  type PlatformFinding,
  type PlatformFindingSeverity,
  type SecurityEventsWindow,
} from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Callout, CalloutDescription, CalloutTitle } from '@quiver/core-ui/components/ui/callout'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Activity, RefreshCw, ShieldAlert } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

const SEVERITY_ORDER: readonly PlatformFindingSeverity[] = ['critical', 'warning', 'info']

const SEVERITY_LABEL: Record<PlatformFindingSeverity, string> = {
  critical: 'Critical',
  warning: 'Warning',
  info: 'Info',
}

function severityBadgeVariant(
  severity: PlatformFindingSeverity,
): 'destructive' | 'secondary' | 'outline' {
  if (severity === 'critical') return 'destructive'
  if (severity === 'warning') return 'secondary'
  return 'outline'
}

function formatOptionalStamp(iso: string | null): string {
  if (iso == null) return 'Never'
  return formatDateTime(iso)
}

export default function AdminStatusRoute() {
  const [windowKey, setWindowKey] = useState<SecurityEventsWindow>('24h')
  const statusQuery = usePlatformStatusQuery()
  const securityQuery = useSecurityEventsSummaryQuery(windowKey)

  const groupedFindings = useMemo(() => {
    const map = new Map<PlatformFindingSeverity, PlatformFinding[]>()
    for (const sev of SEVERITY_ORDER) {
      map.set(sev, [])
    }
    for (const f of statusQuery.data?.findings ?? []) {
      map.get(f.severity)?.push(f)
    }
    return map
  }, [statusQuery.data?.findings])

  const refreshing = statusQuery.isFetching || securityQuery.isFetching

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="size-6" aria-hidden="true" />
            <h1 className="text-2xl font-semibold tracking-tight">Platform status</h1>
          </div>
          <p className="text-muted-foreground mt-1 text-sm">
            Release health, open findings, scheduled job heartbeats, background queues, and security
            events across the platform.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={refreshing}
          onClick={() => {
            void statusQuery.refetch()
            void securityQuery.refetch()
          }}
        >
          <RefreshCw className="mr-1.5 size-4" aria-hidden="true" />
          Refresh
        </Button>
      </div>

      {statusQuery.isLoading ? (
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-56 w-full" />
        </div>
      ) : statusQuery.isError || statusQuery.data == null ? (
        <Callout variant="destructive">
          <CalloutTitle>Could not load platform status.</CalloutTitle>
          <CalloutDescription className="space-y-2">
            <p>The status check failed. Retry to fetch the latest platform health.</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void statusQuery.refetch()}
            >
              Retry
            </Button>
          </CalloutDescription>
        </Callout>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Release and database</CardTitle>
              <CardDescription>
                Checked {formatDateTime(statusQuery.data.checkedAt)}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3 text-sm">
              <Badge variant={statusQuery.data.release.dbOk ? 'secondary' : 'destructive'}>
                Database: {statusQuery.data.release.dbOk ? 'Healthy' : 'Unavailable'}
              </Badge>
              <Badge variant="outline">Env: {statusQuery.data.release.env}</Badge>
              <Badge variant="outline">
                Version: <span className="ml-1 font-mono">{statusQuery.data.release.version}</span>
              </Badge>
              <Badge variant="outline">
                Latest migration:{' '}
                <span className="ml-1 font-mono">
                  {statusQuery.data.release.latestMigration ?? 'none'}
                </span>
              </Badge>
              <Badge variant="outline">
                Assistant MCP: {statusQuery.data.assistant.mcpEnabled ? 'On' : 'Off'}
                {statusQuery.data.assistant.mcpOperatorEnabled ? ' · Operator on' : ''}
                {statusQuery.data.assistant.mcpWriteEnabled ? ' · Writes on' : ''}
              </Badge>
              <Badge variant="outline">
                Active grants: {statusQuery.data.assistant.activeGrantsByScope.read} read /{' '}
                {statusQuery.data.assistant.activeGrantsByScope.read_write} read-write
              </Badge>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Open findings ({statusQuery.data.findings.length})</CardTitle>
              <CardDescription>
                Prioritized conditions detected across jobs, queues, feeds, security, and
                organizations.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {statusQuery.data.findings.length === 0 ? (
                <p className="text-muted-foreground text-sm">No open platform findings.</p>
              ) : (
                SEVERITY_ORDER.map((severity) => {
                  const items = groupedFindings.get(severity) ?? []
                  if (items.length === 0) return null
                  return (
                    <div key={severity} className="space-y-2">
                      <h3 className="text-sm font-semibold">
                        {SEVERITY_LABEL[severity]} ({items.length})
                      </h3>
                      <div className="divide-y rounded-md border">
                        {items.map((finding, idx) => (
                          <div
                            key={`${finding.code}-${finding.orgSlug ?? ''}-${finding.subjectSlug ?? ''}-${idx}`}
                            className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"
                          >
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant={severityBadgeVariant(finding.severity)}>
                                  {SEVERITY_LABEL[finding.severity]}
                                </Badge>
                                <code className="bg-muted rounded px-1.5 py-0.5 font-mono text-xs">
                                  {finding.code}
                                </code>
                                {finding.orgSlug != null ? (
                                  <Badge variant="outline" className="font-mono">
                                    {finding.orgSlug}
                                  </Badge>
                                ) : null}
                                {finding.count > 1 ? (
                                  <Badge variant="secondary">{finding.count}</Badge>
                                ) : null}
                              </div>
                              <p>{finding.summary}</p>
                              <p className="text-muted-foreground text-xs">
                                Since {formatDateTime(finding.since)}
                              </p>
                            </div>
                            <Link
                              to={finding.adminPath}
                              className="text-primary text-sm font-medium underline underline-offset-4"
                            >
                              Open
                            </Link>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })
              )}
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Background work</CardTitle>
                <CardDescription>Queued and recently failed background work items.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline">
                    Pending: {statusQuery.data.backgroundWork.pendingCount}
                  </Badge>
                  <Badge variant="outline">
                    Running: {statusQuery.data.backgroundWork.runningCount}
                  </Badge>
                  <Badge
                    variant={
                      statusQuery.data.backgroundWork.failedLast24hCount > 0
                        ? 'destructive'
                        : 'outline'
                    }
                  >
                    Failed (24h): {statusQuery.data.backgroundWork.failedLast24hCount}
                  </Badge>
                </div>
                <p className="text-muted-foreground text-xs">
                  Oldest pending:{' '}
                  {formatOptionalStamp(statusQuery.data.backgroundWork.oldestPendingAt)}
                </p>
                <Link
                  to="/admin/background-work"
                  className="text-primary inline-block text-sm font-medium underline underline-offset-4"
                >
                  Open background work
                </Link>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Suno file feed</CardTitle>
                <CardDescription>
                  Inbound drops and inbox queue status across connected practices.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline">
                    Drops (7d): {statusQuery.data.sunoInbound.dropsLast7d}
                  </Badge>
                  <Badge
                    variant={
                      statusQuery.data.sunoInbound.failedDropsLast7d > 0 ? 'destructive' : 'outline'
                    }
                  >
                    Failed drops (7d): {statusQuery.data.sunoInbound.failedDropsLast7d}
                  </Badge>
                  <Badge
                    variant={
                      statusQuery.data.sunoInbound.mismatchDropsLast7d > 0 ? 'secondary' : 'outline'
                    }
                  >
                    Mismatches (7d): {statusQuery.data.sunoInbound.mismatchDropsLast7d}
                  </Badge>
                  <Badge
                    variant={
                      statusQuery.data.sunoInbound.inboxObjectCount > 0 ? 'secondary' : 'outline'
                    }
                  >
                    Inbox objects: {statusQuery.data.sunoInbound.inboxObjectCount}
                  </Badge>
                </div>
                <p className="text-muted-foreground text-xs">
                  Oldest inbox object:{' '}
                  {formatOptionalStamp(statusQuery.data.sunoInbound.inboxOldestObjectAt)}
                  {statusQuery.data.sunoInbound.latestSagePublishStatus != null
                    ? ` · Latest Sage publish: ${statusQuery.data.sunoInbound.latestSagePublishStatus}`
                    : ''}
                </p>
                <Link
                  to="/admin/suno-inbound"
                  className="text-primary inline-block text-sm font-medium underline underline-offset-4"
                >
                  Open Suno inbound
                </Link>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Scheduled jobs</CardTitle>
              <CardDescription>
                Latest recorded heartbeat and outcome for each scheduled platform job.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Job</TableHead>
                    <TableHead>Interval</TableHead>
                    <TableHead>Last outcome</TableHead>
                    <TableHead>Last finished</TableHead>
                    <TableHead>Error</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {statusQuery.data.jobs.map((job) => (
                    <TableRow key={job.key}>
                      <TableCell className="font-medium">
                        <div>{job.label}</div>
                        <div className="text-muted-foreground font-mono text-xs">{job.key}</div>
                      </TableCell>
                      <TableCell>{job.expectedIntervalMinutes}m</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant={
                              job.lastOutcome === 'failed'
                                ? 'destructive'
                                : job.lastOutcome === 'partial'
                                  ? 'secondary'
                                  : 'outline'
                            }
                          >
                            {job.lastOutcome ?? 'Never run'}
                          </Badge>
                          {job.overdue ? <Badge variant="destructive">Overdue</Badge> : null}
                        </div>
                      </TableCell>
                      <TableCell>{formatOptionalStamp(job.lastFinishedAt)}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {job.lastErrorCode ?? '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ShieldAlert className="size-5" aria-hidden="true" />
              Security events
            </CardTitle>
            <CardDescription>
              Authorization denials, impersonation, assistant writes, and access changes.
            </CardDescription>
          </div>
          <div className="flex items-center gap-1" role="group" aria-label="Security event window">
            {SECURITY_EVENTS_WINDOWS.map((w) => (
              <Button
                key={w}
                type="button"
                size="sm"
                variant={windowKey === w ? 'default' : 'outline'}
                onClick={() => setWindowKey(w)}
              >
                {w}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {securityQuery.isLoading ? (
            <Skeleton className="h-28 w-full" />
          ) : securityQuery.isError || securityQuery.data == null ? (
            <div className="space-y-2 text-sm">
              <p className="text-destructive">Could not load security events summary.</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void securityQuery.refetch()}
              >
                Retry
              </Button>
            </div>
          ) : (
            (() => {
              const sec = securityQuery.data
              const sumBuckets = (buckets: readonly { count: number }[]) =>
                buckets.reduce((acc, b) => acc + b.count, 0)
              const loginFailuresCount = sumBuckets(sec.loginFailures)
              const accessDeniedCount = sumBuckets(sec.accessDenied)
              const assistantDenialsCount = sumBuckets(sec.assistantDenials)
              const impersonationCount = sumBuckets(sec.impersonationStarted)
              const assistantWritesCount = sumBuckets(sec.assistantWrites)
              const total =
                loginFailuresCount +
                accessDeniedCount +
                assistantDenialsCount +
                impersonationCount +
                assistantWritesCount
              return (
                <>
                  <div className="flex flex-wrap gap-2 text-sm">
                    <Badge variant="secondary">
                      Total ({windowKey}): {total}
                    </Badge>
                    <Badge variant={loginFailuresCount > 0 ? 'destructive' : 'outline'}>
                      Login failures: {loginFailuresCount}
                    </Badge>
                    <Badge variant={accessDeniedCount > 0 ? 'destructive' : 'outline'}>
                      Access denied: {accessDeniedCount}
                    </Badge>
                    <Badge variant={assistantDenialsCount > 0 ? 'secondary' : 'outline'}>
                      Assistant denials: {assistantDenialsCount}
                    </Badge>
                    <Badge variant="outline">Impersonations: {impersonationCount}</Badge>
                    <Badge variant="outline">Assistant writes: {assistantWritesCount}</Badge>
                  </div>
                  {total === 0 ? (
                    <p className="text-muted-foreground text-sm">
                      No security events recorded in the last {windowKey}.
                    </p>
                  ) : null}
                  {sec.phiAccessByOrgAndDay.length > 0 ? (
                    <div className="space-y-1">
                      <h3 className="text-muted-foreground text-xs font-semibold uppercase tracking-wide">
                        Daily PHI access counts
                      </h3>
                      <div className="flex flex-wrap gap-2">
                        {sec.phiAccessByOrgAndDay.map((row, idx) => (
                          <Badge
                            key={`${row.day}-${row.orgSlug ?? 'all'}-${idx}`}
                            variant="outline"
                            className="text-xs"
                          >
                            {row.day}
                            {row.orgSlug != null ? ` (${row.orgSlug})` : ''}: {row.count}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </>
              )
            })()
          )}
        </CardContent>
      </Card>
    </div>
  )
}
