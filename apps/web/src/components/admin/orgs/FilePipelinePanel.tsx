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
  OrgEhrPipelineFile,
  OrgEhrPipelineFileWait,
  OrgResponse,
  SunoFeedKind,
} from '@quiver/types'
import { EHR_SYSTEM_BY_CODE, requireSunoEhrSystem, SUNO_FEED_KINDS } from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from '@quiver/core-ui/components/data-table'
import { Badge } from '@quiver/core-ui/components/ui/badge'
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
import { Files } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

const ALL_KINDS = '__all__'
const ALL_PHASES = '__all__'
const OPEN_PHASES = '__open__'
const SUNO_CODE = requireSunoEhrSystem().code

export type PipelineFilePhase = 'not_started' | 'in_progress' | 'held' | 'consumed' | 'gap'

export const PIPELINE_PHASE_LABEL: Record<PipelineFilePhase, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  held: 'Held',
  consumed: 'Consumed',
  gap: 'Gap',
}

const OPEN_PIPELINE_PHASES = new Set<PipelineFilePhase>(['not_started', 'in_progress', 'held'])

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
  if (wait === 'older_window_pending') {
    return 'Older same-kind night is still importing, so this night cannot consume.'
  }
  return null
}

export function pipelineFilePhase(file: {
  importStatus: string | null
  importCursorRow: number | null
}): PipelineFilePhase {
  if (file.importStatus === 'consumed') return 'consumed'
  if (file.importStatus === 'gap') return 'gap'
  if (file.importStatus === 'importing' && file.importCursorRow == null) return 'held'
  if (file.importStatus === 'importing') return 'in_progress'
  return 'not_started'
}

export function alreadyImportedRowCount(file: OrgEhrInboundFileRow): number | null {
  if (
    file.appliedRowCount == null ||
    file.deferredRowCount == null ||
    file.rowErrorCount == null ||
    file.unattachedRowCount == null
  ) {
    return null
  }
  return Math.max(
    0,
    file.rowCount -
      file.appliedRowCount -
      file.deferredRowCount -
      file.rowErrorCount -
      file.unattachedRowCount,
  )
}

export function latestFilesStatusCopy(
  files: readonly Pick<
    OrgEhrPipelineFile,
    'importStatus' | 'importCursorRow' | 'unattachedRowCount'
  >[],
): string {
  const open = files.filter((file) => {
    const phase = pipelineFilePhase(file)
    return phase !== 'consumed' && phase !== 'gap'
  })
  if (open.length === 0) return `${files.length} latest files consumed or gap.`
  const allHeld = open.every((file) => pipelineFilePhase(file) === 'held')
  const allNotStarted = open.every((file) => pipelineFilePhase(file) === 'not_started')
  const noPatient = files.some((file) => (file.unattachedRowCount ?? 0) > 0)
  let status: string
  if (allHeld) status = `${open.length} of ${files.length} latest files held (leftovers)`
  else if (allNotStarted) status = `${open.length} of ${files.length} latest files not started`
  else status = `${open.length} of ${files.length} latest files still open`
  if (noPatient) status += ' · no patient rows on at least one file'
  return `${status}.`
}

function queryErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 403) {
    return 'Operator access required.'
  }
  return 'Could not load practice files.'
}

function countLabel(value: number | null | undefined): string {
  return value == null ? '—' : String(value)
}

type FilePipelinePanelProps = {
  org: OrgResponse
}

export function FilePipelinePanel({ org }: FilePipelinePanelProps) {
  const connectionQuery = useOrgEhrConnection(org.slug)
  const filesQuery = useOrgEhrInboundFiles(org.slug)
  const pendingFileImportMutation = usePatchOrgEhrPendingFileImportMutation(org.slug)
  const [kindFilter, setKindFilter] = useState(ALL_KINDS)
  const [phaseFilter, setPhaseFilter] = useState(OPEN_PHASES)
  const [queueFileImportDialogOpen, setQueueFileImportDialogOpen] = useState(false)
  const [cancelFileImportDialogOpen, setCancelFileImportDialogOpen] = useState(false)

  const connection = connectionQuery.data
  const unbound = isUnboundPractice(org)
  const sunoClaimed = isSunoClaimed(org)

  const kindFiltered = useMemo(() => {
    const files = filesQuery.data?.files ?? []
    if (kindFilter === ALL_KINDS) return files
    return files.filter((f) => f.kind === kindFilter)
  }, [filesQuery.data?.files, kindFilter])

  const filtered = useMemo(() => {
    if (phaseFilter === ALL_PHASES) return kindFiltered
    if (phaseFilter === OPEN_PHASES) {
      return kindFiltered.filter((f) => OPEN_PIPELINE_PHASES.has(pipelineFilePhase(f)))
    }
    return kindFiltered.filter((f) => pipelineFilePhase(f) === phaseFilter)
  }, [kindFiltered, phaseFilter])

  const phaseCounts = useMemo(() => {
    const counts: Record<PipelineFilePhase, number> = {
      not_started: 0,
      in_progress: 0,
      held: 0,
      consumed: 0,
      gap: 0,
    }
    for (const file of kindFiltered) {
      counts[pipelineFilePhase(file)] += 1
    }
    return counts
  }, [kindFiltered])

  const columns = useMemo((): ColumnDef<OrgEhrInboundFileRow>[] => {
    return [
      {
        id: 'night',
        accessorFn: (file) => file.nightKey ?? 'unknown',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Night" />,
        cell: ({ row }) =>
          row.original.nightKey == null ? 'Unknown night' : row.original.nightKey,
        meta: { label: 'Night' },
      },
      {
        id: 'kind',
        accessorFn: (file) => KIND_LABEL[file.kind],
        header: ({ column }) => <DataTableColumnHeader column={column} title="Kind" />,
        cell: ({ row }) => KIND_LABEL[row.original.kind],
        meta: { label: 'Kind' },
      },
      {
        id: 'phase',
        accessorFn: (file) => pipelineFilePhase(file),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Phase" />,
        cell: ({ row }) => {
          const phase = pipelineFilePhase(row.original)
          return (
            <div>
              <div>{PIPELINE_PHASE_LABEL[phase]}</div>
              {phase === 'held' ? (
                <div className="text-muted-foreground text-xs">
                  Leftovers or an older night is still open.
                </div>
              ) : null}
            </div>
          )
        },
        meta: { label: 'Phase' },
      },
      {
        id: 'received',
        accessorKey: 'receivedAt',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Received" />,
        cell: ({ row }) => formatDateTime(row.original.receivedAt),
        meta: { label: 'Received' },
      },
      {
        id: 'applied',
        accessorFn: (file) => file.appliedRowCount ?? -1,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Applied" />,
        cell: ({ row }) => countLabel(row.original.appliedRowCount),
        meta: { label: 'Applied' },
      },
      {
        id: 'alreadyImported',
        accessorFn: (file) => alreadyImportedRowCount(file) ?? -1,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Already imported" />,
        cell: ({ row }) => countLabel(alreadyImportedRowCount(row.original)),
        meta: { label: 'Already imported' },
      },
      {
        id: 'deferred',
        accessorFn: (file) => file.deferredRowCount ?? -1,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Deferred" />,
        cell: ({ row }) => countLabel(row.original.deferredRowCount),
        meta: { label: 'Deferred' },
      },
      {
        id: 'noPatient',
        accessorFn: (file) => file.unattachedRowCount ?? -1,
        header: ({ column }) => <DataTableColumnHeader column={column} title="No patient" />,
        cell: ({ row }) => countLabel(row.original.unattachedRowCount),
        meta: { label: 'No patient' },
      },
      {
        id: 'rowErrors',
        accessorFn: (file) => file.rowErrorCount ?? -1,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Row errors" />,
        cell: ({ row }) => countLabel(row.original.rowErrorCount),
        meta: { label: 'Row errors' },
      },
      {
        id: 'rowCount',
        accessorKey: 'rowCount',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Rows" />,
        cell: ({ row }) => String(row.original.rowCount),
        meta: { label: 'Rows' },
      },
      {
        id: 'wait',
        accessorFn: (file) => pipelineWaitCopy(file.wait) ?? '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Wait" />,
        cell: ({ row }) => pipelineWaitCopy(row.original.wait) ?? '—',
        meta: { label: 'Wait' },
      },
      {
        id: 'importedAt',
        accessorFn: (file) => file.importedAt ?? '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Imported at" />,
        cell: ({ row }) =>
          row.original.importedAt != null ? formatDateTime(row.original.importedAt) : '—',
        meta: { label: 'Imported at' },
      },
      {
        id: 'slug',
        accessorKey: 'slug',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Slug" />,
        cell: ({ row }) => (
          <div className="font-mono text-xs">
            <div>{row.original.slug}</div>
            {row.original.deliveryId != null ? (
              <div className="text-muted-foreground">{row.original.deliveryId}</div>
            ) : null}
          </div>
        ),
        meta: { label: 'Slug' },
      },
    ]
  }, [])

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
  const filterMiss = !noFiles && filtered.length === 0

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
          <div className="flex flex-wrap gap-4">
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
            <div className="flex max-w-xs flex-col gap-2">
              <Label htmlFor="file-pipeline-phase">Phase</Label>
              <Select value={phaseFilter} onValueChange={setPhaseFilter}>
                <SelectTrigger id="file-pipeline-phase">
                  <SelectValue placeholder="Open" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={OPEN_PHASES}>Open</SelectItem>
                  <SelectItem value={ALL_PHASES}>All phases</SelectItem>
                  {(Object.keys(PIPELINE_PHASE_LABEL) as PipelineFilePhase[]).map((phase) => (
                    <SelectItem key={phase} value={phase}>
                      {PIPELINE_PHASE_LABEL[phase]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {!noFiles ? (
            <div className="flex flex-wrap gap-2">
              {(Object.keys(PIPELINE_PHASE_LABEL) as PipelineFilePhase[]).map((phase) => (
                <Badge key={phase} variant="outline">
                  {PIPELINE_PHASE_LABEL[phase]} {phaseCounts[phase]}
                </Badge>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {filesQuery.data?.truncated === true ? (
        <p className="text-destructive text-sm" role="status">
          Consumed history is truncated ({filesQuery.data.listedCount} consumed files in the 90-day
          window). Open and gap files are still complete.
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
          title="No files match these filters"
          description="Clear the kind or phase filter to see every night."
          noFilterMatches
        />
      ) : (
        <DataTable
          data={filtered}
          columns={columns}
          getRowId={(file) => file.slug}
          accessibleName="Practice file pipeline"
          pageSize={25}
          initialSorting={[{ id: 'night', desc: true }]}
          searchPlaceholder="Search files…"
        />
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
