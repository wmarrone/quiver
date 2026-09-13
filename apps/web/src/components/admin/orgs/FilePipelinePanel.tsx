import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import {
  useOrgEhrConnection,
  useOrgEhrInboundFiles,
  usePatchOrgEhrPendingFileImportMutation,
} from '@/hooks/useOrgEhrConnection'
import { formatDateTime } from '@/lib/format'
import { ApiError } from '@quiver/api-client'
import type {
  OrgEhrInboundFileRow,
  OrgEhrPipelineFileWait,
  OrgResponse,
  SunoFeedKind,
} from '@quiver/types'
import { EHR_SYSTEM_BY_CODE, requireSunoEhrSystem, SUNO_FEED_KINDS } from '@quiver/types'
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
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Files } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

const ALL_KINDS = '__all__'
const SUNO_CODE = requireSunoEhrSystem().code

export function isUnboundPractice(org: OrgResponse): boolean {
  return org.ehrPracticeId == null || org.ehrPracticeId.trim().length === 0
}

export function isSunoClaimed(org: OrgResponse): boolean {
  return !isUnboundPractice(org) && org.ehrSystem === SUNO_CODE
}

export function boundNonSunoName(org: OrgResponse): string {
  return EHR_SYSTEM_BY_CODE.get(org.ehrSystem ?? -1)?.name ?? 'another EHR'
}

const KIND_LABEL: Record<SunoFeedKind, string> = {
  patient: 'Patient',
  appointment: 'Appointment',
  sale: 'Sale',
  line_item: 'Line item',
  payment: 'Payment',
  refund: 'Refund',
  adjustment: 'Adjustment',
  hearing_aid: 'Hearing aid',
}

export function pipelineWaitCopy(wait: OrgEhrPipelineFileWait | null): string | null {
  if (wait === 'patient_gate_closed') {
    return 'Patient CSV gate is closed — hearing-aid file not applied yet.'
  }
  if (wait === 'billing_remap_pending') {
    return 'Billing identity remap is still running — hearing-aid file not applied yet.'
  }
  if (wait === 'parent_not_consumed') {
    return 'Same-night parent file is not consumed yet — not deferred rows in this file.'
  }
  if (wait === 'drop_not_ok') {
    return 'Parent drop is not ok — this slice is not an import candidate.'
  }
  return null
}

export function isUpcomingFile(file: OrgEhrInboundFileRow): boolean {
  return file.importStatus !== 'consumed' && file.importStatus !== 'gap'
}

export function isImportedFile(file: OrgEhrInboundFileRow): boolean {
  return file.importStatus === 'consumed'
}

export function isGapFile(file: OrgEhrInboundFileRow): boolean {
  return file.importStatus === 'gap'
}

function queryErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 403) {
    return 'Operator access required.'
  }
  return 'Could not load practice files.'
}

function rowsCopy(file: OrgEhrInboundFileRow): string {
  const parts = [`${file.rowCount} rows`]
  if (file.appliedRowCount != null) parts.push(`${file.appliedRowCount} applied`)
  if (file.deferredRowCount != null && file.deferredRowCount > 0) {
    parts.push(`${file.deferredRowCount} deferred`)
  }
  if (file.rowErrorCount != null && file.rowErrorCount > 0) {
    parts.push(`${file.rowErrorCount} row errors`)
  }
  if (file.importCursorRow != null) parts.push(`cursor ${file.importCursorRow}`)
  return parts.join(' · ')
}

function statusCopy(file: OrgEhrInboundFileRow): string {
  const importLabel = file.importStatus ?? 'not started'
  return `${importLabel} · drop ${file.dropStatus ?? 'unknown'}`
}

function groupByNight(files: OrgEhrInboundFileRow[]): { nightKey: string; files: OrgEhrInboundFileRow[] }[] {
  const groups = new Map<string, OrgEhrInboundFileRow[]>()
  for (const file of files) {
    const key = file.nightKey ?? 'unknown'
    const list = groups.get(key)
    if (list == null) groups.set(key, [file])
    else list.push(file)
  }
  return [...groups.entries()]
    .sort(([a], [b]) => {
      if (a === 'unknown') return 1
      if (b === 'unknown') return -1
      return b.localeCompare(a)
    })
    .map(([nightKey, nightFiles]) => ({ nightKey, files: nightFiles }))
}

function FileNightTable({ files }: { files: OrgEhrInboundFileRow[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Kind</TableHead>
          <TableHead>Slug</TableHead>
          <TableHead>Received</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Rows</TableHead>
          <TableHead>Wait</TableHead>
          <TableHead>Imported at</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {files.map((file) => (
          <TableRow key={file.slug}>
            <TableCell>{KIND_LABEL[file.kind]}</TableCell>
            <TableCell className="font-mono text-xs">
              <div>{file.slug}</div>
              {file.deliveryId != null ? (
                <div className="text-muted-foreground">{file.deliveryId}</div>
              ) : null}
            </TableCell>
            <TableCell className="text-muted-foreground text-xs">
              {formatDateTime(file.receivedAt)}
            </TableCell>
            <TableCell className="text-muted-foreground text-xs">
              {statusCopy(file)}
              {file.dropFailureReason != null ? ` · ${file.dropFailureReason}` : ''}
            </TableCell>
            <TableCell className="text-muted-foreground text-xs">
              {rowsCopy(file)}
              {file.minSourceUpdatedAt != null || file.maxSourceUpdatedAt != null
                ? ` · bounds ${file.minSourceUpdatedAt != null ? formatDateTime(file.minSourceUpdatedAt) : '—'}–${file.maxSourceUpdatedAt != null ? formatDateTime(file.maxSourceUpdatedAt) : '—'}`
                : ''}
            </TableCell>
            <TableCell className="text-muted-foreground text-xs">
              {pipelineWaitCopy(file.wait) ?? '—'}
            </TableCell>
            <TableCell className="text-muted-foreground text-xs">
              {file.importedAt != null ? formatDateTime(file.importedAt) : '—'}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function BucketSection({
  title,
  description,
  files,
  empty,
}: {
  title: string
  description: string
  files: OrgEhrInboundFileRow[]
  empty: string
}) {
  const nights = groupByNight(files)
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {nights.length === 0 ? (
          <p className="text-muted-foreground text-sm">{empty}</p>
        ) : (
          nights.map((night) => (
            <div key={night.nightKey} className="space-y-2">
              <h3 className="text-sm font-medium">
                {night.nightKey === 'unknown' ? 'Unknown night' : night.nightKey}
              </h3>
              <FileNightTable files={night.files} />
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}

type FilePipelinePanelProps = {
  org: OrgResponse
}

export function FilePipelinePanel({ org }: FilePipelinePanelProps) {
  const connectionQuery = useOrgEhrConnection(org.slug)
  const filesQuery = useOrgEhrInboundFiles(org.slug)
  const pendingFileImportMutation = usePatchOrgEhrPendingFileImportMutation(org.slug)
  const [kindFilter, setKindFilter] = useState(ALL_KINDS)
  const [queueFileImportDialogOpen, setQueueFileImportDialogOpen] = useState(false)
  const [cancelFileImportDialogOpen, setCancelFileImportDialogOpen] = useState(false)

  const connection = connectionQuery.data
  const unbound = isUnboundPractice(org)
  const sunoClaimed = isSunoClaimed(org)

  const filtered = useMemo(() => {
    const files = filesQuery.data?.files ?? []
    if (kindFilter === ALL_KINDS) return files
    return files.filter((f) => f.kind === kindFilter)
  }, [filesQuery.data?.files, kindFilter])

  const upcoming = filtered.filter(isUpcomingFile)
  const imported = filtered.filter(isImportedFile)
  const gap = filtered.filter(isGapFile)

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

  const autoSync = connection?.autoSync
  const importDisabled =
    pendingFileImportMutation.isPending ||
    autoSync == null ||
    !autoSync.enabled ||
    autoSync.pausedAt != null ||
    autoSync.retestRequired

  if (connectionQuery.isLoading || filesQuery.isLoading) {
    return (
      <div className="w-full space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (filesQuery.isError) {
    return (
      <QueryError
        message={queryErrorMessage(filesQuery.error)}
        onRetry={() => void filesQuery.refetch()}
      />
    )
  }

  if (unbound) {
    return (
      <EmptyState
        icon={Files}
        title="No Suno practice bound"
        description="Bind an EHR practice id on this organization before practice files can be claimed here. Split files for unclaimed ids stay on Suno inbound."
      >
        <Link
          to={`/admin/orgs/${encodeURIComponent(org.slug)}`}
          className="text-foreground text-sm underline underline-offset-2"
        >
          Open organization overview
        </Link>
      </EmptyState>
    )
  }

  if (!sunoClaimed) {
    return (
      <EmptyState
        icon={Files}
        title="Suno nightly feed only"
        description={`This practice is bound to ${boundNonSunoName(org)}, not Suno. The nightly CSV pipeline and this page list Suno practice files only.`}
      >
        <Link
          to={`/admin/orgs/${encodeURIComponent(org.slug)}/ehr`}
          className="text-foreground text-sm underline underline-offset-2"
        >
          Open EHR connection
        </Link>
      </EmptyState>
    )
  }

  if (filesQuery.data?.error != null) {
    return <p className="text-destructive text-sm">{filesQuery.data.error}</p>
  }

  const noFiles = (filesQuery.data?.files.length ?? 0) === 0
  const filterMiss = !noFiles && upcoming.length === 0 && imported.length === 0 && gap.length === 0

  return (
    <div className="w-full space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Practice file pipeline</CardTitle>
          <CardDescription>
            {connectionQuery.isError ? null : (
              <>
                Patient CSV gate:{' '}
                {connection?.patientCsvImportedAt != null
                  ? `open since ${formatDateTime(connection.patientCsvImportedAt)}`
                  : 'closed — waiting on a patient file with at least one applied row'}
                {autoSync?.nextDueAt != null
                  ? ` · Next job we expect ${formatDateTime(autoSync.nextDueAt)}`
                  : ''}
                .{' '}
              </>
            )}
            Post-split files for this practice only — missing kinds stay on{' '}
            <Link to="/admin/suno-inbound" className="underline underline-offset-2">
              Suno inbound
            </Link>
            .
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {connectionQuery.isError ? (
            <p className="text-destructive text-sm">Could not load the connection.</p>
          ) : null}
          {autoSync?.pendingFileImportAt != null ? (
            <div className="space-y-2">
              <p className="text-sm">
                File import queued {formatDateTime(autoSync.pendingFileImportAt)} — due-now each
                harvest wake (up to ~30 minutes to start). That harvest applies pending practice
                files first and can run hours. It holds a harvest slot (the heavy slot on first-night
                or remap). Cancel restores the next wake; it does not abort an in-flight drain.
              </p>
              {autoSync.pausedAt != null ? (
                <p className="text-destructive text-sm">
                  Queued, but auto-sync is paused — the scheduled job will not pick this up until the
                  pause is cleared.
                </p>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pendingFileImportMutation.isPending}
                onClick={() => setCancelFileImportDialogOpen(true)}
              >
                {pendingFileImportMutation.isPending ? <Spinner className="mr-2 size-4" /> : null}
                Cancel file import queue
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={importDisabled}
              onClick={() => setQueueFileImportDialogOpen(true)}
            >
              Import pending files now
            </Button>
          )}
          <div className="flex max-w-xs flex-col gap-2">
            <Label htmlFor="file-pipeline-kind">Kind</Label>
            <Select value={kindFilter} onValueChange={setKindFilter}>
              <SelectTrigger id="file-pipeline-kind">
                <SelectValue placeholder="All kinds" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_KINDS}>All kinds</SelectItem>
                {SUNO_FEED_KINDS.map((kind) => (
                  <SelectItem key={kind} value={kind}>
                    {KIND_LABEL[kind]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {filesQuery.data?.truncated === true ? (
        <p className="text-destructive text-sm" role="status">
          Consumed history is truncated ({filesQuery.data.listedCount} consumed files in the 90-day
          window). Upcoming and gap files are still complete.
        </p>
      ) : null}

      {noFiles ? (
        <EmptyState
          icon={Files}
          title="No practice files yet"
          description="Waiting on tonight’s drop. This page lists files after they are split — not the inbound inbox."
        />
      ) : filterMiss ? (
        <EmptyState
          icon={Files}
          title="No files match this kind"
          description="Clear the kind filter to see every night."
          noFilterMatches
        />
      ) : (
        <>
          <BucketSection
            title="Upcoming"
            description="Not consumed yet — null or importing, plus slices whose parent drop is not ok."
            files={upcoming}
            empty="Nothing waiting to import."
          />
          <BucketSection
            title="Imported"
            description="Consumed practice files in the last 90 days."
            files={imported}
            empty="No consumed files in this window."
          />
          {gap.length > 0 ? (
            <BucketSection
              title="Gap"
              description="Aged continuity — not a successful import."
              files={gap}
              empty=""
            />
          ) : null}
        </>
      )}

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
    </div>
  )
}
