import {
  useDeleteOrgEhrConnectionMutation,
  useOrgEhrConnection,
  useOrgEhrConnectionRuns,
  usePatchOrgEhrAutoSyncMutation,
  usePatchOrgEhrPendingFileImportMutation,
  usePutOrgEhrConnectionMutation,
  useSyncOrgEhrAppointmentsFromMutation,
  useSyncOrgEhrClinicalMeasuresMutation,
  useHydrateOrgEhrMetadataMutation,
  useSyncOrgEhrConnectionMutation,
  useTestOrgEhrConnectionMutation,
} from '@/hooks/useOrgEhrConnection'
import { EhrBindingDialog } from '@/components/admin/orgs/EhrBindingDialog'
import { formatDate, formatDateTime } from '@/lib/format'
import { ApiError } from '@quiver/api-client'
import type {
  AppointmentsHarvestStateResponse,
  IncrementalHarvestStateResponse,
  OrgEhrConnectionCountsByKind,
  CdrIngestionRunPatientMeasurePatient,
  OrgEhrConnectionProbes,
  OrgEhrPipelineFile,
  OrgResponse,
  PatientMeasuresHarvestStateResponse,
} from '@quiver/types'
import {
  AUTO_SYNC_INTERVAL_MIN_MINUTES,
  EHR_SYSTEM_BY_CODE,
  INCREMENTAL_HARVEST_KINDS,
} from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@quiver/core-ui/components/ui/tooltip'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

type EhrConnectionPanelProps = {
  org: OrgResponse
}

const KIND_LABELS: Record<keyof OrgEhrConnectionCountsByKind, string> = {
  clinic: 'clinics',
  ehr_user: 'users',
  appointment_type: 'types',
  tag: 'tags',
  managed_care_plan: 'plans',
  referral_source: 'referral sources',
  patient: 'patients',
  patient_policy: 'policies',
  visit: 'visits',
  device: 'devices',
  noah_clinical: 'measures',
  invoice: 'invoices',
  line_item: 'line items',
  payment: 'payments',
}

function formatWrittenCounts(counts: OrgEhrConnectionCountsByKind): string {
  const parts: string[] = []
  for (const [key, label] of Object.entries(KIND_LABELS) as Array<
    [keyof OrgEhrConnectionCountsByKind, string]
  >) {
    if (counts[key] > 0) {
      parts.push(`${counts[key]} ${label}`)
    }
  }
  return parts.length > 0 ? parts.join(', ') : 'none'
}

function formatCreatedUpdatedCounts(
  created: OrgEhrConnectionCountsByKind,
  updated: OrgEhrConnectionCountsByKind,
): string {
  const parts: string[] = []
  for (const [key, label] of Object.entries(KIND_LABELS) as Array<
    [keyof OrgEhrConnectionCountsByKind, string]
  >) {
    const c = created[key]
    const u = updated[key]
    if (c === 0 && u === 0) continue
    const bits: string[] = []
    if (c > 0) bits.push(`${c} new`)
    if (u > 0) bits.push(`${u} updated`)
    parts.push(`${bits.join(', ')} ${label}`)
  }
  return parts.length > 0 ? parts.join('; ') : 'none'
}

function formatIncrementalWatermarks(state: IncrementalHarvestStateResponse): string {
  const parts: string[] = []
  for (const kind of INCREMENTAL_HARVEST_KINDS) {
    const watermark = state[kind]
    if (watermark != null) {
      parts.push(`${kind.replace('_', ' ')} ${formatRelativeTime(watermark)}`)
    }
  }
  return parts.length > 0 ? parts.join('; ') : 'Not yet synced incrementally.'
}

function formatPatientMeasureHarvest(stats: CdrIngestionRunPatientMeasurePatient): string {
  const base = `patient ${stats.patientEhrId}: ${stats.sessions} sessions, ${stats.measuresWritten} measures, ${stats.skipped} skipped, ${stats.decodeFailures} decode failures`
  return stats.error != null ? `${base} — ${stats.error}` : base
}

function formatRelativeTime(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return iso
  const diffSec = Math.round((ms - Date.now()) / 1000)
  const abs = Math.abs(diffSec)
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
  if (abs < 60) return rtf.format(diffSec, 'second')
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute')
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour')
  return rtf.format(Math.round(diffSec / 86400), 'day')
}

function formatAppointmentsBackfillState(state: AppointmentsHarvestStateResponse): string | null {
  if (state.backfillCompletedAt != null) {
    return `Historical appointment backfill completed to ${formatDate(state.earliestBackfillEpoch)}.`
  }
  const backfillFrom = state.backfillFromMoment
  if (backfillFrom == null) {
    return null
  }
  const epochMs = Date.parse(state.earliestBackfillEpoch)
  const backfillMs = Date.parse(backfillFrom)
  const monthsTotal = Number.isFinite(epochMs)
    ? Math.max(1, Math.round((Date.now() - epochMs) / (30 * 24 * 60 * 60 * 1000)))
    : null
  const monthsCovered =
    Number.isFinite(backfillMs) && Number.isFinite(epochMs)
      ? Math.max(0, Math.round((Date.now() - backfillMs) / (30 * 24 * 60 * 60 * 1000)))
      : null
  const progress =
    monthsTotal != null && monthsCovered != null ? ` (${monthsCovered}/${monthsTotal} months)` : ''
  return `Historical appointment backfill in progress through ${formatDate(backfillFrom)}${progress}.`
}

function formatPatientMeasuresHarvestState(state: PatientMeasuresHarvestStateResponse): string {
  if (state.fullPassCompletedAt != null) {
    return `All patients harvested (${formatRelativeTime(state.fullPassCompletedAt)})`
  }
  if (state.nextPatientId != null) {
    return `In progress — next patient id ${state.nextPatientId}`
  }
  return 'Not yet harvested.'
}

function staffPatientWarning(probes: OrgEhrConnectionProbes): string | null {
  const parts: string[] = []
  if (!probes.staff.ok) {
    parts.push(`Staff: ${probes.staff.error ?? 'failed'}`)
  }
  if (!probes.patient.ok) {
    parts.push(`Patients: ${probes.patient.error ?? 'failed'}`)
  }
  return parts.length > 0 ? parts.join(' ') : null
}

function pipelineWaitCopy(file: OrgEhrPipelineFile): string | null {
  if (file.wait === 'patient_gate_closed') {
    return 'Patient CSV gate is closed — hearing-aid file not applied yet.'
  }
  if (file.wait === 'billing_remap_pending') {
    return 'Billing identity remap is still running — hearing-aid file not applied yet.'
  }
  if (file.wait === 'parent_not_consumed') {
    return 'Same-night parent file is not consumed yet — not deferred rows in this file.'
  }
  return null
}

function lastTestBadgeVariant(status: string): 'default' | 'destructive' | 'secondary' {
  if (status === 'success') return 'default'
  if (status === 'failed') return 'destructive'
  return 'secondary'
}

function formatRunDuration(startedAt: string, finishedAt: string | null): string {
  const startMs = Date.parse(startedAt)
  if (!Number.isFinite(startMs)) return '—'
  const endMs =
    finishedAt != null && Number.isFinite(Date.parse(finishedAt))
      ? Date.parse(finishedAt)
      : Date.now()
  const totalSeconds = Math.max(0, Math.floor((endMs - startMs) / 1000))
  if (totalSeconds < 60) return `${totalSeconds}s`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes < 60) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
  }
  const hours = Math.floor(minutes / 60)
  const remMinutes = minutes % 60
  return remMinutes > 0 ? `${hours}h ${remMinutes}m` : `${hours}h`
}

const APPOINTMENT_SYNC_MAX_YEARS = 10

function earliestAppointmentSyncDate(): string {
  const d = new Date(Date.now() - APPOINTMENT_SYNC_MAX_YEARS * 365.25 * 24 * 60 * 60 * 1000)
  return d.toISOString().slice(0, 10)
}

function todayDateInputValue(): string {
  return new Date().toISOString().slice(0, 10)
}

export function EhrConnectionPanel({ org }: EhrConnectionPanelProps) {
  const connectionQuery = useOrgEhrConnection(org.slug, org.ehrSystem != null)
  const runsQuery = useOrgEhrConnectionRuns(
    org.slug,
    org.ehrSystem != null && connectionQuery.data?.bearerTokenConfigured,
  )
  const putMutation = usePutOrgEhrConnectionMutation(org.slug)
  const autoSyncMutation = usePatchOrgEhrAutoSyncMutation(org.slug)
  const pendingFileImportMutation = usePatchOrgEhrPendingFileImportMutation(org.slug)
  const deleteMutation = useDeleteOrgEhrConnectionMutation(org.slug)
  const testMutation = useTestOrgEhrConnectionMutation(org.slug)
  const hydrateMetadataMutation = useHydrateOrgEhrMetadataMutation(org.slug)
  const syncMutation = useSyncOrgEhrConnectionMutation(org.slug)
  const syncAppointmentsMutation = useSyncOrgEhrAppointmentsFromMutation(org.slug)
  const syncClinicalMeasuresMutation = useSyncOrgEhrClinicalMeasuresMutation(org.slug)

  const [bindingDialogOpen, setBindingDialogOpen] = useState(false)
  const [tokenDialogOpen, setTokenDialogOpen] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [appointmentSyncDialogOpen, setAppointmentSyncDialogOpen] = useState(false)
  const [clinicalMeasuresSyncDialogOpen, setClinicalMeasuresSyncDialogOpen] = useState(false)
  const [fullResyncDialogOpen, setFullResyncDialogOpen] = useState(false)
  const [queueFileImportDialogOpen, setQueueFileImportDialogOpen] = useState(false)
  const [cancelFileImportDialogOpen, setCancelFileImportDialogOpen] = useState(false)
  const [appointmentSyncFromDate, setAppointmentSyncFromDate] = useState('')
  const [bearerToken, setBearerToken] = useState('')
  const [autoSyncIntervalDraft, setAutoSyncIntervalDraft] = useState('')

  const bound = org.ehrSystem != null
  const connection = connectionQuery.data
  const running =
    (connection?.ingestRunning ?? false) ||
    (runsQuery.data?.items.some((r) => r.status === 'running') ?? false)
  const showConnectionLoading = bound && connectionQuery.isLoading
  const syncDisabled = !connection?.bearerTokenConfigured || running
  const patientCsvGateOpen = connection?.patientCsvImportedAt != null
  const fileImportQueued = connection?.autoSync?.pendingFileImportAt != null
  const refreshDisabled = syncDisabled || !patientCsvGateOpen || fileImportQueued

  useEffect(() => {
    const minutes = connection?.autoSync?.intervalMinutes
    setAutoSyncIntervalDraft(minutes != null ? String(minutes) : '')
  }, [connection?.autoSync?.intervalMinutes])

  async function handleSaveToken() {
    if (bearerToken.length < 16) {
      toast.error('Bearer token must be at least 16 characters')
      return
    }
    try {
      await putMutation.mutateAsync({ bearerToken })
      toast.success('Bearer token saved — re-test the connection before enabling auto-sync')
      setBearerToken('')
      setTokenDialogOpen(false)
    } catch {
      toast.error('Failed to save bearer token')
    }
  }

  async function handleAutoSyncToggle(enabled: boolean) {
    try {
      await autoSyncMutation.mutateAsync({ enabled })
      toast.success(enabled ? 'Scheduled auto-sync enabled' : 'Scheduled auto-sync disabled')
    } catch {
      toast.error(
        enabled
          ? 'Could not enable auto-sync (successful Test connection required)'
          : 'Could not disable auto-sync',
      )
    }
  }

  async function handleAutoSyncIntervalSave() {
    const raw = autoSyncIntervalDraft.trim()
    const intervalMinutes = raw.length === 0 ? null : Number.parseInt(raw, 10)
    if (
      raw.length > 0 &&
      (!Number.isFinite(intervalMinutes) || intervalMinutes! < AUTO_SYNC_INTERVAL_MIN_MINUTES)
    ) {
      toast.error(
        `Interval must be blank (platform default) or at least ${AUTO_SYNC_INTERVAL_MIN_MINUTES} minutes`,
      )
      return
    }
    try {
      await autoSyncMutation.mutateAsync({
        enabled: Boolean(connection?.autoSync?.enabled),
        intervalMinutes,
      })
      toast.success('Auto-sync interval saved')
    } catch {
      toast.error('Failed to save auto-sync interval')
    }
  }

  async function handleQueueFileImport() {
    try {
      await pendingFileImportMutation.mutateAsync({ pendingFileImport: true })
      toast.success('File import queued for the next harvest wake')
      setQueueFileImportDialogOpen(false)
    } catch {
      toast.error('Could not queue file import')
    }
  }

  async function handleCancelQueuedFileImport() {
    try {
      await pendingFileImportMutation.mutateAsync({ pendingFileImport: false })
      toast.success('Queued file import cancelled')
      setCancelFileImportDialogOpen(false)
    } catch {
      toast.error('Could not cancel queued file import')
    }
  }

  async function handleTest() {
    try {
      const result = await testMutation.mutateAsync()
      if (result.status === 'unbound') {
        const name = result.practice.name != null ? ` — ${result.practice.name}` : ''
        const tz = result.practice.timezone != null ? ` (${result.practice.timezone})` : ''
        const warning = staffPatientWarning(result.probes)
        const title = `Suno practice ${result.practice.id}${name}${tz}. Enter this id as the org EHR practice id (Edit binding), then Test connection again.`
        if (warning != null) {
          toast.message(title, { description: warning })
        } else {
          toast.message(title)
        }
        return
      }
      const warning = staffPatientWarning(result.probes)
      if (warning != null) {
        toast.success(`Connected to practice ${result.practice.id}`, { description: warning })
      } else {
        toast.success(`Connected to practice ${result.practice.id}`)
      }
    } catch (e) {
      toast.error(e instanceof ApiError && e.detail != null ? e.detail : 'Connection test failed')
    }
  }

  async function handleHydrateMetadata() {
    try {
      await hydrateMetadataMutation.mutateAsync()
      toast.success('Metadata hydrate started')
    } catch (e) {
      toast.error(
        e instanceof ApiError && e.detail != null ? e.detail : 'Failed to start metadata hydrate',
      )
    }
  }

  async function handleSync(mode: 'incremental' | 'full' = 'incremental') {
    try {
      await syncMutation.mutateAsync({ mode })
      toast.success(mode === 'full' ? 'Break-glass full harvest started' : 'API refresh started')
      if (mode === 'full') {
        setFullResyncDialogOpen(false)
      }
    } catch {
      toast.error('Failed to start sync')
    }
  }

  async function handleAppointmentSyncFromDate() {
    if (appointmentSyncFromDate.length === 0) {
      toast.error('Choose a start date')
      return
    }
    if (appointmentSyncFromDate < earliestAppointmentSyncDate()) {
      toast.error(`Start date must be within the last ${APPOINTMENT_SYNC_MAX_YEARS} years`)
      return
    }
    if (appointmentSyncFromDate > todayDateInputValue()) {
      toast.error('Start date must not be in the future')
      return
    }
    try {
      await syncAppointmentsMutation.mutateAsync(appointmentSyncFromDate)
      toast.success('Appointment sync started')
      setAppointmentSyncDialogOpen(false)
      setAppointmentSyncFromDate('')
    } catch {
      toast.error('Failed to start appointment sync')
    }
  }

  async function handleClinicalMeasuresSync() {
    try {
      await syncClinicalMeasuresMutation.mutateAsync()
      toast.success('Clinical measures sync started')
      setClinicalMeasuresSyncDialogOpen(false)
    } catch (e) {
      toast.error(
        e instanceof ApiError
          ? (e.detail ?? e.title)
          : 'Failed to start clinical measures sync',
      )
    }
  }

  async function handleDelete() {
    try {
      await deleteMutation.mutateAsync()
      toast.success('EHR connection removed')
      setDeleteDialogOpen(false)
    } catch {
      toast.error('Failed to remove connection')
    }
  }

  const showSyncSection = bound && !showConnectionLoading

  return (
    <>
      <div className="flex flex-col gap-8">
        <Card id="org-ehr-connection" className="scroll-mt-4">
          <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
            <div className="space-y-1">
              <CardTitle>EHR connection</CardTitle>
              <CardDescription>
                {bound
                  ? 'EHR tenant binding and API bearer token for this practice.'
                  : 'Bind this practice to an EHR, then add an API bearer token to sync clinical data.'}{' '}
                Suno API client settings (base URL, retries, page delay) are on{' '}
                <Link to="/admin/platform-settings" className="underline underline-offset-2">
                  Platform settings
                </Link>
                .
              </CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => setBindingDialogOpen(true)}>
              {bound ? 'Edit binding' : 'Configure binding'}
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">EHR system</dt>
                <dd className="font-medium">
                  {bound ? (EHR_SYSTEM_BY_CODE.get(org.ehrSystem!)?.name ?? 'Unknown') : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">EHR Practice ID</dt>
                <dd className="font-medium">{org.ehrPracticeId ?? '—'}</dd>
              </div>
            </dl>

            {!bound ? (
              <p className="text-muted-foreground text-sm">
                Configure binding to set the EHR Practice ID, then add a bearer token below.
              </p>
            ) : showConnectionLoading ? (
              <Skeleton className="h-24 w-full" />
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground text-sm">Token:</span>
                  {connection?.bearerTokenConfigured && connection.bearerTokenPreview != null ? (
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Badge variant="secondary" className="font-mono">
                            {connection.bearerTokenPreview}
                          </Badge>
                        </TooltipTrigger>
                        <TooltipContent>
                          Showing the first and last 4 characters of the stored token.
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  ) : (
                    <Badge variant="outline">Not configured</Badge>
                  )}
                  {connection?.bearerTokenRotatedAt != null ? (
                    <span className="text-muted-foreground text-xs">
                      rotated {formatDateTime(connection.bearerTokenRotatedAt)}
                    </span>
                  ) : null}
                </div>

                {connection?.lastTest != null ? (
                  <div className="space-y-2">
                    <p className="text-muted-foreground text-sm">
                      Last test:{' '}
                      <Badge variant={lastTestBadgeVariant(connection.lastTest.status)}>
                        {connection.lastTest.status}
                      </Badge>{' '}
                      {formatDateTime(connection.lastTest.at)}
                    </p>
                    {connection.lastTest.error != null ? (
                      <p
                        className={
                          connection.lastTest.status === 'failed'
                            ? 'text-destructive text-sm'
                            : 'text-muted-foreground text-sm'
                        }
                      >
                        {connection.lastTest.error}
                      </p>
                    ) : null}
                    {connection.lastTest.status === 'unbound' &&
                    connection.lastTest.practice != null ? (
                      <div className="bg-muted/40 space-y-1 rounded-md border p-3 text-sm">
                        <p className="font-medium">Suno practice (copy into Edit binding)</p>
                        <p>
                          Practice id:{' '}
                          <span className="font-mono">{connection.lastTest.practice.id}</span>
                        </p>
                        {connection.lastTest.practice.name != null ? (
                          <p>Name: {connection.lastTest.practice.name}</p>
                        ) : null}
                        {connection.lastTest.practice.timezone != null ? (
                          <p>Timezone: {connection.lastTest.practice.timezone}</p>
                        ) : null}
                        <p className="text-muted-foreground">
                          Enter this id as the org EHR practice id, then Test connection again.{' '}
                          <button
                            type="button"
                            className="underline underline-offset-2"
                            onClick={() => setBindingDialogOpen(true)}
                          >
                            Edit binding
                          </button>
                        </p>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {connection?.metadataHydratedAt != null ? (
                  <p className="text-muted-foreground text-sm">
                    Last metadata hydrate: {formatDateTime(connection.metadataHydratedAt)}
                  </p>
                ) : null}

                {connection?.lastSync != null ? (
                  <p className="text-muted-foreground text-sm">
                    Last sync:{' '}
                    <Badge
                      variant={connection.lastSync.status === 'succeeded' ? 'default' : 'secondary'}
                    >
                      {connection.lastSync.status}
                    </Badge>{' '}
                    ({formatWrittenCounts(connection.lastSync.countsByKind)}){' '}
                    {formatDateTime(connection.lastSync.at)}
                  </p>
                ) : null}

                {connection?.incrementalHarvestState != null ? (
                  <p className="text-muted-foreground text-sm">
                    Incremental sync watermarks:{' '}
                    {formatIncrementalWatermarks(connection.incrementalHarvestState)}
                  </p>
                ) : null}

                {connection?.appointmentsHarvestState != null
                  ? (() => {
                      const backfill = formatAppointmentsBackfillState(
                        connection.appointmentsHarvestState,
                      )
                      return backfill != null ? (
                        <p className="text-muted-foreground text-sm">{backfill}</p>
                      ) : null
                    })()
                  : null}

                {connection?.patientMeasuresHarvestState != null ? (
                  <p className="text-muted-foreground text-sm">
                    Clinical measures harvest:{' '}
                    {formatPatientMeasuresHarvestState(connection.patientMeasuresHarvestState)}
                  </p>
                ) : null}

                {connection?.bearerTokenConfigured && connection.autoSync != null ? (
                  <div className="bg-muted/40 space-y-3 rounded-md border p-3">
                    <div className="flex items-center justify-between gap-4">
                      <div className="space-y-1">
                        <p className="text-sm font-medium">Scheduled incremental sync</p>
                        <p className="text-muted-foreground text-xs">
                          Gated practices harvest every ~30-minute job during weekday 08:00–18:00
                          Chicago. Overnight, weekend, and ungated orgs use the interval below
                          (default {connection.autoSync.effectiveIntervalMinutes} min). Harvest
                          still applies files — it is not paused overnight.
                        </p>
                      </div>
                      <Switch
                        checked={connection.autoSync.enabled}
                        disabled={
                          autoSyncMutation.isPending ||
                          (!connection.autoSync.enabled &&
                            connection.lastTest?.status !== 'success')
                        }
                        onCheckedChange={(checked) => void handleAutoSyncToggle(checked)}
                      />
                    </div>
                    {connection.autoSync.retestRequired ? (
                      <p className="text-destructive text-sm">
                        Re-test required — last test is not a matching success. Auto-sync stays
                        enabled but scheduled runs skip this org until Test connection succeeds.
                      </p>
                    ) : null}
                    {connection.autoSync.pausedAt != null ? (
                      <p className="text-destructive text-sm">
                        Paused after consecutive scheduled failures
                        {connection.autoSync.pauseReason != null
                          ? ` (${connection.autoSync.pauseReason})`
                          : ''}
                        . Run Test connection, or switch auto-sync off and back on, to resume.
                        Saving an interval does not clear a pause.
                      </p>
                    ) : null}
                    {connection.autoSync.nextDueAt != null ? (
                      <p className="text-muted-foreground text-sm">
                        Next job we expect: {formatDateTime(connection.autoSync.nextDueAt)} (
                        {formatRelativeTime(connection.autoSync.nextDueAt)})
                      </p>
                    ) : null}
                    {connection.autoSync.lastScheduledFinishedAt != null ? (
                      <p className="text-muted-foreground text-sm">
                        Last scheduled run:{' '}
                        {formatDateTime(connection.autoSync.lastScheduledFinishedAt)}
                        {connection.autoSync.lastScheduledSuccessAt != null
                          ? ` · last success ${formatDateTime(connection.autoSync.lastScheduledSuccessAt)}`
                          : ''}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="space-y-1">
                        <Label htmlFor="auto-sync-interval">
                          Overnight / weekend / ungated interval (minutes)
                        </Label>
                        <Input
                          id="auto-sync-interval"
                          className="w-40"
                          inputMode="numeric"
                          placeholder={`Default ${connection.autoSync.effectiveIntervalMinutes}`}
                          value={autoSyncIntervalDraft}
                          onChange={(e) => setAutoSyncIntervalDraft(e.target.value)}
                        />
                        <p className="text-muted-foreground text-xs">
                          Cannot be faster than {AUTO_SYNC_INTERVAL_MIN_MINUTES} minutes (Scheduler
                          tick). Blank uses the platform default.
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={autoSyncMutation.isPending}
                        onClick={() => void handleAutoSyncIntervalSave()}
                      >
                        Save interval
                      </Button>
                    </div>
                    {connection.autoSync.pendingFileImportAt != null ? (
                      <div className="space-y-2">
                        <p className="text-sm">
                          File import queued {formatDateTime(connection.autoSync.pendingFileImportAt)}{' '}
                          — due-now each harvest wake (up to ~30 minutes to start). That harvest
                          applies pending practice files first and can run hours. It holds a harvest
                          slot (the heavy slot on first-night or remap). Cancel restores the next
                          wake; it does not abort an in-flight drain.
                        </p>
                        {connection.autoSync.pausedAt != null ? (
                          <p className="text-destructive text-sm">
                            Queued, but auto-sync is paused — the scheduled job will not pick this
                            up until the pause is cleared.
                          </p>
                        ) : null}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={pendingFileImportMutation.isPending}
                          onClick={() => setCancelFileImportDialogOpen(true)}
                        >
                          {pendingFileImportMutation.isPending ? (
                            <Spinner className="mr-2 size-4" />
                          ) : null}
                          Cancel file import queue
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={
                          pendingFileImportMutation.isPending ||
                          !connection.autoSync.enabled ||
                          connection.autoSync.pausedAt != null ||
                          connection.autoSync.retestRequired
                        }
                        onClick={() => setQueueFileImportDialogOpen(true)}
                      >
                        Import pending files now
                      </Button>
                    )}
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => setTokenDialogOpen(true)}>
                    {connection?.bearerTokenConfigured ? 'Rotate bearer token' : 'Set bearer token'}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!connection?.bearerTokenConfigured || testMutation.isPending}
                    onClick={() => void handleTest()}
                  >
                    {testMutation.isPending ? <Spinner className="mr-2 size-4" /> : null}
                    Test connection
                  </Button>
                  <Button
                    variant="outline"
                    disabled={syncDisabled || hydrateMetadataMutation.isPending}
                    onClick={() => void handleHydrateMetadata()}
                  >
                    {hydrateMetadataMutation.isPending || running ? (
                      <Spinner className="mr-2 size-4" />
                    ) : null}
                    Hydrate metadata
                  </Button>
                  {connection?.bearerTokenConfigured ? (
                    <Button variant="destructive" onClick={() => setDeleteDialogOpen(true)}>
                      Delete connection
                    </Button>
                  ) : null}
                </div>
                <p className="text-muted-foreground text-xs">
                  Hydrate metadata pulls clinics, staff, appointment types, tags, plans, and
                  referral sources only — not patients.
                </p>
              </>
            )}
          </CardContent>
        </Card>

        {showSyncSection && connection != null ? (
          <Card>
            <CardHeader>
              <CardTitle>Practice file pipeline</CardTitle>
              <CardDescription>
                Patient CSV gate:{' '}
                {connection.patientCsvImportedAt != null
                  ? `open since ${formatDateTime(connection.patientCsvImportedAt)}`
                  : 'closed — waiting on a patient file with at least one applied row'}
                {connection.autoSync?.nextDueAt != null
                  ? ` · Next job we expect ${formatDateTime(connection.autoSync.nextDueAt)}`
                  : ''}
                . Last file per kind — ids, counts, and timestamps only.{' '}
                <Link to="/admin/suno-inbound" className="underline underline-offset-2">
                  Open inbound inbox
                </Link>
              </CardDescription>
            </CardHeader>
            <CardContent>
              {connectionQuery.isError ? (
                <p className="text-destructive text-sm">Could not load the connection.</p>
              ) : connection.pipeline.error != null ? (
                <p className="text-destructive text-sm">{connection.pipeline.error}</p>
              ) : connection.pipeline.files.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  No practice files yet — waiting on tonight’s drop.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Kind</TableHead>
                      <TableHead>Slug</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Rows</TableHead>
                      <TableHead>Wait</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {connection.pipeline.files.map((file) => (
                      <TableRow key={file.slug}>
                        <TableCell>{file.kind}</TableCell>
                        <TableCell className="font-mono text-xs">{file.slug}</TableCell>
                        <TableCell>
                          {file.importStatus ?? file.status}
                          {file.dropStatus != null ? ` · drop ${file.dropStatus}` : ''}
                        </TableCell>
                        <TableCell className="text-muted-foreground text-xs">
                          {file.rowCount} rows
                          {file.appliedRowCount != null ? ` · ${file.appliedRowCount} applied` : ''}
                          {file.deferredRowCount != null && file.deferredRowCount > 0
                            ? ` · ${file.deferredRowCount} deferred (hard-edge rows, file may stay importing)`
                            : ''}
                          {file.rowErrorCount != null && file.rowErrorCount > 0
                            ? ` · ${file.rowErrorCount} row errors (row fate, not a file state named error)`
                            : ''}
                        </TableCell>
                        <TableCell className="text-muted-foreground text-xs">
                          {pipelineWaitCopy(file) ?? '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        ) : null}

        {showSyncSection ? (
          <Card id="org-ehr-sync-runs" className="scroll-mt-4">
            <CardHeader className="gap-3">
              <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
                <CardTitle>Recent EHR Sync Runs</CardTitle>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span>
                          <Button
                            size="sm"
                            disabled={refreshDisabled || syncMutation.isPending}
                            onClick={() => void handleSync('incremental')}
                          >
                            {syncMutation.isPending || running ? (
                              <Spinner className="mr-2 size-4" />
                            ) : null}
                            Refresh API data
                          </Button>
                        </span>
                      </TooltipTrigger>
                      {!patientCsvGateOpen ? (
                        <TooltipContent>
                          Patient CSV has not been imported yet. Use Import pending files now.
                        </TooltipContent>
                      ) : fileImportQueued ? (
                        <TooltipContent>
                          File import is queued. Wait for pending practice files to finish, or cancel
                          the queue.
                        </TooltipContent>
                      ) : null}
                    </Tooltip>
                  </TooltipProvider>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={syncDisabled || syncMutation.isPending}
                    onClick={() => setFullResyncDialogOpen(true)}
                  >
                    Break-glass full harvest
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={
                      syncDisabled ||
                      syncAppointmentsMutation.isPending ||
                      syncClinicalMeasuresMutation.isPending
                    }
                    onClick={() => setAppointmentSyncDialogOpen(true)}
                  >
                    {syncAppointmentsMutation.isPending ? (
                      <Spinner className="mr-2 size-4" />
                    ) : null}
                    Sync appointments from date
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={
                      syncDisabled ||
                      syncAppointmentsMutation.isPending ||
                      syncClinicalMeasuresMutation.isPending
                    }
                    onClick={() => setClinicalMeasuresSyncDialogOpen(true)}
                  >
                    {syncClinicalMeasuresMutation.isPending ? (
                      <Spinner className="mr-2 size-4" />
                    ) : null}
                    Sync all clinical measures
                  </Button>
                </div>
              </div>
              <CardDescription className="w-full space-y-3">
                <p>
                  On-demand harvest from the Suno API. Nightly practice files apply on the scheduled
                  tick (or <strong>Import pending files now</strong> on the connection card), not
                  from these buttons.
                </p>
                <dl className="grid gap-x-10 gap-y-3 sm:grid-cols-2">
                  <div className="space-y-0.5">
                    <dt className="text-foreground font-medium">Refresh API data</dt>
                    <dd>
                      Records changed since the last successful run (usually minutes of intra-day
                      residual). Does not import practice files.
                    </dd>
                  </div>
                  <div className="space-y-0.5">
                    <dt className="text-foreground font-medium">Break-glass full harvest</dt>
                    <dd>
                      Attended recovery for this practice. Walks the API without watermarks and can
                      take hours. Do not use as a routine refresh.
                    </dd>
                  </div>
                  <div className="space-y-0.5">
                    <dt className="text-foreground font-medium">Sync appointments from date</dt>
                    <dd>
                      Visits only, from a chosen date through today. Does not harvest patients or
                      other kinds.
                    </dd>
                  </div>
                  <div className="space-y-0.5">
                    <dt className="text-foreground font-medium">Sync all clinical measures</dt>
                    <dd>
                      NOAH sessions for every synced patient. Not included in Refresh API data.
                    </dd>
                  </div>
                </dl>
                <ul className="list-disc space-y-1 pl-4">
                  <li>
                    <strong>Hydrate metadata</strong> lives on the connection card above — it is not
                    one of these buttons.
                  </li>
                  <li>
                    A <strong>partial</strong> run means some API kinds failed after writes. File
                    consume, defer, and row error live on the pipeline card.
                  </li>
                  <li>
                    This table refreshes every 2 seconds while a run is in progress, and about every
                    15 seconds while a file import is queued.
                  </li>
                </ul>
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!patientCsvGateOpen ? (
                <p className="text-muted-foreground mb-3 text-xs">
                  Patient CSV has not been imported yet. Use Import pending files now.
                </p>
              ) : null}
              {!connection?.bearerTokenConfigured ? (
                <p className="text-muted-foreground text-sm">
                  Set a bearer token on the EHR connection above before running a sync.
                </p>
              ) : runsQuery.isLoading ? (
                <Skeleton className="h-32 w-full" />
              ) : runsQuery.data != null && runsQuery.data.items.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Status</TableHead>
                      <TableHead>Trigger</TableHead>
                      <TableHead>Started</TableHead>
                      <TableHead>Duration</TableHead>
                      <TableHead>Counts</TableHead>
                      <TableHead>Errors</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {runsQuery.data.items.map((run) => (
                      <TableRow key={run.slug}>
                        <TableCell>
                          <Badge
                            variant={
                              run.status === 'running'
                                ? 'secondary'
                                : run.status === 'interrupted' ||
                                    run.status === 'failed' ||
                                    run.status === 'partial'
                                  ? 'destructive'
                                  : 'outline'
                            }
                          >
                            {run.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-muted-foreground text-xs">
                          {run.sourceRef === 'suno-scheduled-incremental'
                            ? 'Scheduled'
                            : 'Operator'}
                        </TableCell>
                        <TableCell className="text-muted-foreground text-xs">
                          {formatDateTime(run.startedAt)}
                        </TableCell>
                        <TableCell className="text-muted-foreground text-xs">
                          {formatRunDuration(run.startedAt, run.finishedAt)}
                        </TableCell>
                        <TableCell className="text-xs">
                          {formatCreatedUpdatedCounts(
                            run.countsCreatedByKind,
                            run.countsUpdatedByKind,
                          )}
                        </TableCell>
                        <TableCell className="max-w-md text-xs">
                          {run.kindErrors.length > 0 ? (
                            <ul className="text-destructive list-disc pl-4">
                              {run.kindErrors.map((err) => (
                                <li key={`${run.slug}-${err.kind}`} className="space-y-0.5">
                                  <div>
                                    <span className="font-medium">{err.kind}:</span> {err.error}
                                  </div>
                                  {err.requestUrl != null ? (
                                    <div className="text-muted-foreground font-mono">
                                      {err.requestUrl}
                                      {err.requestParams != null &&
                                      Object.keys(err.requestParams).length > 0
                                        ? ` ?${new URLSearchParams(err.requestParams).toString()}`
                                        : ''}
                                    </div>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                          ) : run.appointmentWindows != null &&
                            run.appointmentWindows.length > 0 ? (
                            <ul className="text-muted-foreground list-disc pl-4">
                              {run.appointmentWindows.map((w) => (
                                <li key={`${run.slug}-${w.from}-${w.phase}`}>
                                  {w.phase}: {formatDate(w.from)} → {formatDate(w.to)} — {w.seen}{' '}
                                  seen / {w.written} written ({w.status})
                                </li>
                              ))}
                            </ul>
                          ) : run.patientMeasurePatients.length > 0 ? (
                            <ul className="text-muted-foreground list-disc pl-4">
                              {run.patientMeasurePatients.map((stats) => (
                                <li key={`${run.slug}-${stats.patientEhrId}`}>
                                  {formatPatientMeasureHarvest(stats)}
                                </li>
                              ))}
                              {run.patientMeasurePatientsOmitted != null &&
                              run.patientMeasurePatientsOmitted > 0 ? (
                                <li>and {run.patientMeasurePatientsOmitted} more</li>
                              ) : null}
                            </ul>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-muted-foreground text-sm">No sync runs yet.</p>
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>

      <EhrBindingDialog org={org} open={bindingDialogOpen} onOpenChange={setBindingDialogOpen} />

      <Dialog open={tokenDialogOpen} onOpenChange={setTokenDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {connection?.bearerTokenConfigured ? 'Rotate' : 'Set'} bearer token
            </DialogTitle>
            <DialogDescription>
              Stored encrypted in the database. Never displayed back. Only the first 4 and last 4
              characters are stored for identification.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="bearer-token">Bearer token</Label>
            <Input
              id="bearer-token"
              type="password"
              minLength={16}
              value={bearerToken}
              onChange={(e) => setBearerToken(e.target.value)}
              autoComplete="off"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTokenDialogOpen(false)}>
              Cancel
            </Button>
            <Button disabled={putMutation.isPending} onClick={() => void handleSaveToken()}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete EHR connection?</DialogTitle>
            <DialogDescription>
              Removes the stored bearer token and connection record. Sync history remains in the
              database.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => void handleDelete()}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={appointmentSyncDialogOpen} onOpenChange={setAppointmentSyncDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sync appointments from date</DialogTitle>
            <DialogDescription>
              Pulls appointments from the chosen date through today in 180-day windows for explicit
              historical backfill. Ongoing visit catch-up uses incremental watermarks during Refresh
              API data / Break-glass full harvest. Does not run clinic, patient, or other harvest
              steps. Maximum lookback is {APPOINTMENT_SYNC_MAX_YEARS} years.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="appointment-sync-from-date">Start date</Label>
            <Input
              id="appointment-sync-from-date"
              type="date"
              min={earliestAppointmentSyncDate()}
              max={todayDateInputValue()}
              value={appointmentSyncFromDate}
              onChange={(e) => setAppointmentSyncFromDate(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAppointmentSyncDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={syncAppointmentsMutation.isPending || appointmentSyncFromDate.length === 0}
              onClick={() => void handleAppointmentSyncFromDate()}
            >
              Start sync
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={fullResyncDialogOpen} onOpenChange={setFullResyncDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Break-glass full harvest {org.name}?</DialogTitle>
            <DialogDescription>
              Recovery for {org.name}, not a refresh. Walks this practice without watermarks and
              can take hours at ~200k patients. Policy, device, and sale-item harvest wait until
              the first patient CSV is imported; after that file, this is the unwatermarked walk
              including the sale-item service-date sweep. Do not use this as a routine refresh —
              Refresh API data is the watermarked residual.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFullResyncDialogOpen(false)}>
              Cancel
            </Button>
            <Button disabled={syncMutation.isPending} onClick={() => void handleSync('full')}>
              Start break-glass full harvest
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={queueFileImportDialogOpen} onOpenChange={setQueueFileImportDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Import pending files now?</DialogTitle>
            <DialogDescription>
              This does not import instantly. The next harvest wake (up to ~30 minutes) starts it.
              That harvest applies pending practice files first and can run hours. API residual runs
              on the same wake after a short walker, or on the next wake after a long one. Enabling
              scheduled sync is not enough — first-night files will not drain without this click.
              Cancel restores the next wake; it does not abort an in-flight drain.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setQueueFileImportDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={pendingFileImportMutation.isPending}
              onClick={() => void handleQueueFileImport()}
            >
              {pendingFileImportMutation.isPending ? <Spinner className="mr-2 size-4" /> : null}
              Import pending files now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={cancelFileImportDialogOpen} onOpenChange={setCancelFileImportDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel file import queue?</DialogTitle>
            <DialogDescription>
              Cancel restores the next wake to the ordinary cadence. It does not abort a drain that
              is already running.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelFileImportDialogOpen(false)}>
              Keep queued
            </Button>
            <Button
              disabled={pendingFileImportMutation.isPending}
              onClick={() => void handleCancelQueuedFileImport()}
            >
              {pendingFileImportMutation.isPending ? <Spinner className="mr-2 size-4" /> : null}
              Yes, cancel queue
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={clinicalMeasuresSyncDialogOpen}
        onOpenChange={setClinicalMeasuresSyncDialogOpen}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sync all clinical measures</DialogTitle>
            <DialogDescription>
              Pulls NOAH sessions for every synced patient in one background job. Runs clinical
              measures and NOAH device enrichment only — it does not re-harvest clinics, staff,
              patients, or visits. Run a full sync first so patients and devices exist locally.
              Large practices may take a long time.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setClinicalMeasuresSyncDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={syncClinicalMeasuresMutation.isPending}
              onClick={() => void handleClinicalMeasuresSync()}
            >
              Start sync
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
