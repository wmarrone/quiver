import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Check } from 'lucide-react'
import {
  NOAH_ES_PATIENT_FIELDS,
  NOAH_ES_PATIENT_MANAGEMENT_GRANT,
  NOAH_ES_USER_ACCOUNT_ACCESS_LEVEL,
  noahEsRequestedGrantOrder,
  type NoahEsConnectionResponse,
  type NoahEsGrantSummary,
  type NoahEsHarvestRunSummary,
  type NoahEsOperatorStatus,
  type NoahEsReadProbe,
} from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@quiver/core-ui/components/ui/tabs'

const DATA_TYPE_LABEL: Record<string, string> = {
  '1': 'audiogram',
  '3': 'real-ear',
  '4': 'real-ear',
  '16': 'tympanometry',
  '125': 'speech',
  '126': 'speech',
  '137': 'usage log',
  '129': 'fitting',
  '130': 'fitting',
  '131': 'fitting',
  '132': 'fitting',
  '133': 'fitting',
}

const PATIENT_FIELDS = new Set<string>(NOAH_ES_PATIENT_FIELDS)
const REQUEST_ORDER = noahEsRequestedGrantOrder()

function grantLabel(name: string): string {
  if (name === NOAH_ES_PATIENT_MANAGEMENT_GRANT) return 'Patient management'
  const label = DATA_TYPE_LABEL[name]
  return label != null ? `${name} ${label}` : name
}

function grantGroup(name: string): 'patient' | 'data' | 'account' | 'management' {
  if (name === NOAH_ES_PATIENT_MANAGEMENT_GRANT) return 'management'
  if (name === NOAH_ES_USER_ACCOUNT_ACCESS_LEVEL) return 'account'
  if (/^\d+$/.test(name)) return 'data'
  if (PATIENT_FIELDS.has(name)) return 'patient'
  return 'patient'
}

function byRequestOrder(names: readonly string[]): string[] {
  return [...names].sort((left, right) => {
    const leftAt = REQUEST_ORDER.indexOf(left)
    const rightAt = REQUEST_ORDER.indexOf(right)
    return (
      (leftAt === -1 ? REQUEST_ORDER.length : leftAt) -
      (rightAt === -1 ? REQUEST_ORDER.length : rightAt)
    )
  })
}

function requestedNames(summary: NoahEsGrantSummary): string[] {
  return byRequestOrder([
    ...summary.granted,
    ...summary.denied,
    ...summary.pending,
    ...summary.missing,
  ])
}

function hasGrant(summary: NoahEsGrantSummary): boolean {
  return (
    summary.granted.length +
      summary.denied.length +
      summary.pending.length +
      summary.missing.length >
    0
  )
}

function checkedAtLabel(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function readProbeText(probe: NoahEsReadProbe): string {
  const when = checkedAtLabel(probe.checkedAt)
  if (probe.list === 'failed') {
    return `Patient list failed. Last check ${when}.`
  }
  if (probe.list === 'empty') {
    return `Patient list ok. No patients, so no chart was opened. Last check ${when}.`
  }
  if (probe.detail === 'ok') {
    return `Patient list ok. Chart opened. Last check ${when}.`
  }
  return `Patient list ok. Chart could not be opened. Last check ${when}.`
}

function statusBadgeVariant(
  status: NoahEsOperatorStatus,
): 'success' | 'warning' | 'destructive' | 'secondary' {
  if (status === 'connected_full') return 'success'
  if (status === 'connected_partial' || status === 'pending_approval') return 'warning'
  if (status === 'denied' || status === 'revoked') return 'destructive'
  return 'secondary'
}

const STATUS_LABEL: Record<NoahEsOperatorStatus, string> = {
  not_started: 'Not started',
  pending_approval: 'Pending approval',
  connected_full: 'Connected — full',
  connected_partial: 'Connected — partial',
  denied: 'Denied',
  revoked: 'Revoked',
}

export function NoahEsConnectionPanel({
  loading,
  error,
  connection,
  startError,
  refreshError,
  updateError,
  starting,
  refreshing,
  updating,
  harvesting = false,
  harvestError = null,
  onHarvest,
  onStart,
  onRefresh,
  onUpdate,
}: {
  loading: boolean
  error: boolean
  connection: NoahEsConnectionResponse | undefined
  startError: string | null
  refreshError: string | null
  updateError: string | null
  starting: boolean
  refreshing: boolean
  updating: boolean
  harvesting?: boolean
  harvestError?: string | null
  onHarvest?: () => void
  onStart: (tenantId: string) => void
  onRefresh: () => void
  onUpdate: () => void
}): ReactNode {
  const [tenantDraft, setTenantDraft] = useState(connection?.claimedTenantId ?? '')
  const retryTenantId = connection?.tenantId == null ? (connection?.claimedTenantId ?? null) : null
  useEffect(() => {
    if (retryTenantId != null) {
      setTenantDraft(retryTenantId)
    }
  }, [retryTenantId])
  if (loading) {
    return (
      <div className="w-full space-y-4" aria-busy="true">
        <p>Loading NOAH ES status</p>
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }
  if (error || connection == null) {
    return <p>NOAH ES status could not be loaded.</p>
  }
  const status = connection.operatorStatus
  const showForm = connection.tenantId == null
  const showReconnect = status === 'revoked' || status === 'denied'
  const showUpdate = connection.tenantId != null && !showReconnect && status !== 'pending_approval'
  const showRefresh = status !== 'not_started'
  const refusalStillListed = hasGrant(connection.grantSummary)
  const connected = status === 'connected_full' || status === 'connected_partial'
  return (
    <div className="grid w-full items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-4" data-testid="noah-es-connection-main">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Badge variant={statusBadgeVariant(status)}>{STATUS_LABEL[status]}</Badge>
          {connection.tenantId != null ? (
            <p className="text-sm">
              Tenant ID{' '}
              <span className="font-mono" data-testid="noah-es-tenant-id">
                {connection.tenantId}
              </span>
            </p>
          ) : null}
          {connection.source != null ? (
            <p className="text-muted-foreground text-sm">Source {connection.source}</p>
          ) : null}
        </div>
        {connection.portalUrl != null || showUpdate || showRefresh ? (
          <div className="flex flex-wrap items-center gap-2">
            {connection.portalUrl != null ? (
              <Button asChild>
                <a
                  href={connection.portalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="noah-es-portal-url"
                >
                  Open Noah portal
                </a>
              </Button>
            ) : null}
            {showReconnect ? (
              <Button type="button" variant="outline" onClick={onUpdate} disabled={updating}>
                Reconnect
              </Button>
            ) : null}
            {showUpdate ? (
              <Button type="button" variant="outline" onClick={onUpdate} disabled={updating}>
                Update request
              </Button>
            ) : null}
            {showRefresh ? (
              <Button type="button" variant="outline" onClick={onRefresh} disabled={refreshing}>
                Refresh grant
              </Button>
            ) : null}
          </div>
        ) : null}
        {status === 'connected_partial' ? (
          <p className="text-sm" role="status">
            Connected — partial. Quiver will not use what was denied, is still pending, or was not
            returned. Update request is how to ask again.
          </p>
        ) : null}
        {connection.grantUpdatePending ? (
          <p className="text-sm" role="status">
            A wider request is waiting for approval in the Noah portal. Approve it, then refresh the
            grant.
          </p>
        ) : null}
        {connection.readProbe != null ? (
          <p className="text-muted-foreground text-sm">{readProbeText(connection.readProbe)}</p>
        ) : null}
        {status === 'connected_full' ? (
          <p className="text-sm">Every requested field and data type is granted.</p>
        ) : null}
        {status === 'denied' || (status === 'revoked' && refusalStillListed) ? (
          <p className="text-sm" role="status">
            Nothing requested is approved. Approve the connection again, then refresh the grant.
          </p>
        ) : null}
        {status === 'revoked' && !refusalStillListed ? (
          <p className="text-sm" role="status">
            This practice is not connected. Approve the connection again, then refresh the grant.
          </p>
        ) : null}
        {status === 'pending_approval' ? (
          <p className="text-sm">
            Approve the connection in the Noah portal, then refresh the grant.
          </p>
        ) : null}
      </div>
      {connected ? (
        <NoahEsEventIngestCard
          ingest={connection.eventIngest}
          practiceSlug={connection.practiceSlug}
        />
      ) : null}
      <div className="min-w-0 space-y-4 lg:col-span-2">
        {onHarvest != null && connected ? (
          <HarvestStatus
            harvest={connection.latestHarvest}
            harvesting={harvesting}
            harvestError={harvestError}
            onHarvest={onHarvest}
          />
        ) : null}
        {connection.lastFailure === 'client_credentials_rejected' ? (
          <p className="text-destructive text-sm">HIMSA rejected the app credentials.</p>
        ) : null}
        {retryTenantId != null ? (
          <p className="text-sm">
            The last attempt did not finish. Submit this tenant ID again:{' '}
            <span className="font-mono" data-testid="noah-es-retry-tenant-id">
              {retryTenantId}
            </span>
          </p>
        ) : null}
        {startError != null ? <p className="text-destructive text-sm">{startError}</p> : null}
        {updateError != null ? <p className="text-destructive text-sm">{updateError}</p> : null}
        {refreshError != null ? <p className="text-destructive text-sm">{refreshError}</p> : null}
        {showForm ? (
          <form
            className="max-w-md space-y-2"
            onSubmit={(event) => {
              event.preventDefault()
              onStart(tenantDraft)
            }}
          >
            <label className="block space-y-1 text-sm" htmlFor="noah-es-tenant-id-input">
              Tenant ID
              <Input
                id="noah-es-tenant-id-input"
                name="tenantId"
                value={tenantDraft}
                autoComplete="off"
                onChange={(event) => {
                  setTenantDraft(event.target.value)
                }}
              />
            </label>
            <p className="text-muted-foreground text-sm">
              Find this in the Noah ES portal under My Account.{' '}
              <a
                className="text-primary underline underline-offset-4"
                href="https://himsanoah.atlassian.net/wiki/spaces/AD/pages/3814457376/How+to+find+my+Tenant+ID"
                target="_blank"
                rel="noopener noreferrer"
              >
                How to find my Tenant ID
              </a>
            </p>
            <Button type="submit" disabled={starting || tenantDraft.trim().length === 0}>
              Start connection
            </Button>
          </form>
        ) : null}
        {hasGrant(connection.grantSummary) ? (
          <GrantTable summary={connection.grantSummary} />
        ) : null}
      </div>
    </div>
  )
}

function approvalClass(value: string): string {
  if (value === 'Denied') return 'text-destructive'
  if (value === 'Pending') return 'text-warning-foreground'
  return 'text-muted-foreground'
}

function CheckMark({ label }: { label: string }): ReactNode {
  return (
    <span className="text-success-foreground inline-flex" role="img" aria-label={label}>
      <Check className="size-4" aria-hidden />
    </span>
  )
}

function ApprovalMark({ value }: { value: string }): ReactNode {
  if (value === 'Yes') {
    return <CheckMark label="Approved" />
  }
  if (value === 'Not returned') {
    return <span className="sr-only">Not returned</span>
  }
  return <span className={approvalClass(value)}>{value}</span>
}

function approvalCell(name: string, summary: NoahEsGrantSummary): string {
  if (summary.granted.includes(name)) return 'Yes'
  if (summary.denied.includes(name)) return 'Denied'
  if (summary.pending.includes(name)) return 'Pending'
  return 'Not returned'
}

const GROUP_LABEL = {
  patient: 'Patient fields',
  data: 'Data types',
  account: 'User account',
  management: 'Patient management',
} as const

function GrantTable({ summary }: { summary: NoahEsGrantSummary }): ReactNode {
  const granted = new Set(summary.granted)
  const names = requestedNames(summary)
  const groups = (['patient', 'data', 'account', 'management'] as const)
    .map((key) => {
      const groupNames = names.filter((name) => grantGroup(name) === key)
      return {
        key,
        label: GROUP_LABEL[key],
        names: groupNames,
        approved: groupNames.filter((name) => granted.has(name)).length,
      }
    })
    .filter((group) => group.names.length > 0)
  const first = groups[0]
  if (first == null) return null
  return (
    <Tabs defaultValue={first.key}>
      <TabsList>
        {groups.map((group) => (
          <TabsTrigger key={group.key} value={group.key}>
            {group.label}
            <span
              className={
                group.approved === group.names.length
                  ? 'text-success-foreground font-normal'
                  : 'text-muted-foreground font-normal'
              }
            >
              {group.approved} of {group.names.length}
            </span>
          </TabsTrigger>
        ))}
      </TabsList>
      {groups.map((group) => (
        <TabsContent key={group.key} value={group.key} className="p-0">
          <FieldTable label={group.label} names={group.names} summary={summary} />
        </TabsContent>
      ))}
    </Tabs>
  )
}

function FieldTable({
  label,
  names,
  summary,
}: {
  label: string
  names: readonly string[]
  summary: NoahEsGrantSummary
}): ReactNode {
  return (
    <Table
      accessibleName={`NOAH ES ${label}`}
      maxHeight="420px"
      containerClassName="rounded-none border-0 shadow-none"
    >
      <TableHeader sticky>
        <TableRow>
          <TableHead>Field</TableHead>
          <TableHead>Requested</TableHead>
          <TableHead>Approved</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {names.map((name) => {
          const approved = approvalCell(name, summary)
          return (
            <TableRow key={name}>
              <TableCell>{grantLabel(name)}</TableCell>
              <TableCell>
                <CheckMark label="Requested" />
              </TableCell>
              <TableCell>
                <ApprovalMark value={approved} />
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

function HarvestStatus({
  harvest,
  harvesting,
  harvestError,
  onHarvest,
}: {
  harvest: NoahEsHarvestRunSummary | null
  harvesting: boolean
  harvestError: string | null
  onHarvest: () => void
}): ReactNode {
  const running = harvest?.status === 'running' || harvesting
  return (
    <div className="space-y-2" data-testid="noah-es-harvest">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={onHarvest} disabled={running}>
          {running ? 'Harvest running' : 'Harvest'}
        </Button>
        {harvest == null ? <p className="text-sm">No harvest yet.</p> : null}
        {harvest != null ? (
          <p className="text-sm" role="status">
            {harvest.status === 'stopped' && harvest.stopReason === 'not_connected' ? (
              `${harvestLabel(harvest.status)}.`
            ) : (
              <>
                {harvestLabel(harvest.status)}. Patients {harvest.patientsSeen}. Failed{' '}
                {harvest.patientsFailed}. Actions {harvest.actionsCaptured}. Measures{' '}
                {harvest.measuresWritten}. Measure writes failed {harvest.measuresFailed}. Capture
                only {harvest.actionsCaptureOnly}. Skipped {harvest.actionsSkippedDenied}.
              </>
            )}
          </p>
        ) : null}
        {harvest != null && parseRejectedLine(harvest.parseRejected ?? {}) != null ? (
          <p className="text-sm" role="status">
            {parseRejectedLine(harvest.parseRejected ?? {})}
          </p>
        ) : null}
      </div>
      {harvest?.stopReason != null ? (
        <p className="text-sm" role="status">
          {stopReasonLabel(harvest.stopReason)}
        </p>
      ) : null}
      {harvest?.actionIdMissing === true ? (
        <p className="text-sm" role="status">
          A session or action had no id, so later action reads were skipped.
        </p>
      ) : null}
      {harvestError != null ? <p className="text-destructive text-sm">{harvestError}</p> : null}
    </div>
  )
}

function parseRejectedLine(
  counts: Partial<NoahEsHarvestRunSummary['parseRejected']>,
): string | null {
  const parts = Object.entries(counts).flatMap(([reason, count]) =>
    count > 0 ? [`${reason} ${count}`] : [],
  )
  if (parts.length === 0) return null
  return `Parse rejected: ${parts.join('. ')}.`
}

function stopReasonLabel(reason: NonNullable<NoahEsHarvestRunSummary['stopReason']>): string {
  switch (reason) {
    case 'not_connected':
      return 'Stopped because the practice was not connected when the grant was read.'
    case 'credentials_rejected':
      return 'Stopped because HIMSA rejected the app credentials.'
    case 'list_failed':
      return 'Stopped because the patient list could not be read.'
    case 'failure_cap':
      return 'Stopped after consecutive patient failures.'
    default: {
      const _exhaustive: never = reason
      return _exhaustive
    }
  }
}

function formatNoticeTime(value: string | null): string {
  if (value == null) return 'has not arrived'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'has not arrived'
  return `arrived ${date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`
}

function NoahEsEventIngestCard({
  ingest,
  practiceSlug,
}: {
  ingest: NoahEsConnectionResponse['eventIngest']
  practiceSlug: string
}): ReactNode {
  const stateLabel =
    ingest.subscriptionState === 'active'
      ? 'Registration is active.'
      : ingest.subscriptionState === 'missing'
        ? 'Registration is missing. NOAH no longer has it, or it points somewhere else.'
        : ingest.subscriptionState === 'failed'
          ? 'Registration failed. Refresh grant tries again.'
          : 'Registration is not in place. Refresh grant registers it when this environment registers webhooks. That is also expected when this API address is not public HTTPS, and on the US target until HIMSA confirms the US API host.'
  const age =
    ingest.oldestPendingAgeSeconds == null
      ? 'No notices are waiting.'
      : `Oldest waiting notice is ${ingest.oldestPendingAgeSeconds} seconds old.`
  return (
    <Card className="w-full lg:col-start-2 lg:row-start-1" data-testid="noah-es-event-ingest">
      <CardHeader>
        <CardTitle>Change notices</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1">
        <p>{stateLabel}</p>
        <p>
          {ingest.pendingCount} waiting. {age} Zero waiting is not a sign that notices are healthy.
        </p>
        <p>
          Last notice {formatNoticeTime(ingest.lastEventReceivedAt)}. A change usually appears in
          seconds. It can wait out a deploy, a full harvest, or the 30-minute catch-up.
        </p>
      </CardContent>
      <CardFooter>
        <Link
          className="text-primary underline underline-offset-4"
          to={`/admin/orgs/${encodeURIComponent(practiceSlug)}/noah-es/activity`}
        >
          Webhook history
        </Link>
      </CardFooter>
    </Card>
  )
}

function harvestLabel(status: NoahEsHarvestRunSummary['status']): string {
  switch (status) {
    case 'running':
      return 'Running'
    case 'succeeded':
      return 'Succeeded'
    case 'partial':
      return 'Partial'
    case 'stopped':
      return 'Stopped'
    case 'failed':
      return 'Failed'
    case 'interrupted':
      return 'Interrupted'
    default: {
      const _exhaustive: never = status
      return _exhaustive
    }
  }
}
