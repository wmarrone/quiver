import { AudiogramTrigger } from '@/components/clinicalReview/PatientDetail/AudiogramTrigger'
import { RawPayloadTrigger } from '@/components/clinicalReview/PatientDetail/RawPayloadTrigger'
import {
  useCdrPatient,
  useClinicalMeasuresSyncRun,
  useSyncPatientClinicalMeasuresMutation,
} from '@/hooks/useCdrPatients'
import { liveCdrPatientDetail } from '@/lib/clinicalReview/liveCdrPatientDetail'
import {
  buildClinicalMeasureRows,
  extractRemEarSide,
  formatRemDeviceSlugs,
  remSessionClinicalSummary,
  type RemMeasureSessionGroup,
} from '@/lib/remMeasureSessions'
import { formatDateTime } from '@/lib/format'
import { ApiError } from '@quiver/api-client'
import {
  CDR_PATIENT_DETAIL_MEASURES_LIMIT,
  CDR_PATIENT_DETAIL_MEASURES_LIMIT_MESSAGE,
  MEASURE_CLASS_BY_CODE,
  MEASURE_TYPE_BY_CODE,
  type CdrClinicalMeasuresSyncRunResponse,
  type CdrIngestionRunPatientMeasurePatient,
  type CdrPatientLiveDetailResponse,
  type CdrPatientMeasureItem,
} from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'

function measureSummary(data: Record<string, unknown> | undefined, typeCode: string): string {
  if (data == null) return '—'
  if (typeCode === 'SPCH') {
    const examType = typeof data.examType === 'string' ? data.examType : null
    if (examType === 'quick_sin') {
      const lists = Array.isArray(data.lists) ? data.lists : []
      const snrValues = lists
        .map((l) => (typeof l === 'object' && l != null && 'snrLossDb' in l ? l.snrLossDb : null))
        .filter((v): v is number => typeof v === 'number')
      if (snrValues.length > 0) {
        const avg = snrValues.reduce((a, b) => a + b, 0) / snrValues.length
        return `QuickSIN avg SNR loss ${avg.toFixed(1)} dB`
      }
      return 'QuickSIN'
    }
  }
  if (typeCode === 'USLG') {
    const status = typeof data.payloadStatus === 'string' ? data.payloadStatus : null
    if (status === 'metadata_only') return 'Logging (metadata only)'
    return 'Usage logging'
  }
  if (typeCode === 'AUDG') {
    const ears = Array.isArray(data.ears) ? data.ears : []
    const points = ears.reduce((sum, ear) => {
      if (typeof ear !== 'object' || ear == null || !Array.isArray(ear.tonePoints)) return sum
      return sum + ear.tonePoints.length
    }, 0)
    if (points === 0) return 'Audiogram'
    const ac = ears.filter(
      (e) => typeof e === 'object' && e != null && e.stimulusOutput === 'AC',
    ).length
    const bc = ears.filter(
      (e) => typeof e === 'object' && e != null && e.stimulusOutput === 'BC',
    ).length
    if (ac > 0 || bc > 0) {
      const traceParts = [
        `${ears.length} trace${ears.length === 1 ? '' : 's'}`,
        ac > 0 ? `${ac} AC` : null,
        bc > 0 ? `${bc} BC` : null,
      ].filter((p): p is string => p != null)
      return `${points} points · ${traceParts.join(', ')}`
    }
    return `${points} threshold points`
  }
  if (typeCode === 'REMS') {
    const curves = Array.isArray(data.curves) ? data.curves : []
    return curves.length > 0 ? `${curves.length} REM curve(s)` : 'REM'
  }
  if (typeCode === 'TYMP') return 'Tympanometry'
  return '—'
}

function remEarSourceLabel(measure: CdrPatientMeasureItem, multiEar: boolean): string {
  const typeName = MEASURE_TYPE_BY_CODE.get(measure.typeCode)?.name ?? measure.typeCode
  if (!multiEar) return typeName
  const ear = extractRemEarSide(measure)
  const earName = ear === 'left' ? 'Left' : ear === 'right' ? 'Right' : 'Ear'
  return `${earName} · ${typeName}`
}

function remSessionClassName(group: RemMeasureSessionGroup): string {
  const codes = [...new Set(group.measures.map((m) => m.classCode))]
  if (codes.length === 1) {
    return MEASURE_CLASS_BY_CODE.get(codes[0]!)?.name ?? codes[0]!
  }
  return codes.map((code) => MEASURE_CLASS_BY_CODE.get(code)?.name ?? code).join(' / ')
}

function formatSyncStats(stats: CdrIngestionRunPatientMeasurePatient): string {
  const newMeasures =
    stats.measuresWritten > 0
      ? `${stats.measuresWritten} new measure${stats.measuresWritten === 1 ? '' : 's'}`
      : 'existing measures refreshed'
  return `${stats.sessions} sessions, ${newMeasures}, ${stats.skipped} skipped, ${stats.decodeFailures} decode failures`
}

function clinicalMeasuresSyncToastVariant(
  run: CdrClinicalMeasuresSyncRunResponse,
  stats: CdrIngestionRunPatientMeasurePatient | undefined,
): 'error' | 'warning' | 'success' {
  if (run.fatal != null || run.status === 'failed') return 'error'
  if (stats?.status === 'failed') return 'error'
  if (run.status === 'partial' || (stats?.decodeFailures ?? 0) > 0) return 'warning'
  return 'success'
}

type MeasuresCardProps = {
  data: CdrPatientLiveDetailResponse
  /** Platform operators can trigger a per-patient NOAH harvest. */
  showSyncClinicalMeasures?: boolean
}

export function MeasuresCard({ data, showSyncClinicalMeasures = false }: MeasuresCardProps) {
  const patientQuery = useCdrPatient(data.patient.slug)
  const detail = liveCdrPatientDetail(patientQuery.data) ?? data
  const canPhi = detail.rawPayloadAccess === 'granted'
  const syncMutation = useSyncPatientClinicalMeasuresMutation(detail.patient.slug)
  const [activeRunSlug, setActiveRunSlug] = useState<string | null>(null)
  const runQuery = useClinicalMeasuresSyncRun(activeRunSlug)
  const syncing = activeRunSlug != null && runQuery.data?.status === 'running'
  const measureRows = useMemo(() => buildClinicalMeasureRows(detail.measures), [detail.measures])

  useEffect(() => {
    const run = runQuery.data
    if (activeRunSlug == null || run == null || run.status === 'running') return

    setActiveRunSlug(null)
    void patientQuery.refetch()

    if (run.fatal != null) {
      toast.error(`Clinical measures sync failed: ${run.fatal}`)
      return
    }

    const stats = run.patientMeasurePatients[0]
    const variant = clinicalMeasuresSyncToastVariant(run, stats)
    const detail = stats != null ? formatSyncStats(stats) : `status ${run.status}`
    const message =
      variant === 'success'
        ? `Clinical measures sync complete: ${detail}`
        : variant === 'warning'
          ? `Clinical measures sync finished with issues: ${detail}`
          : `Clinical measures sync failed: ${detail}`

    if (variant === 'success') toast.success(message)
    else if (variant === 'warning') toast.warning(message)
    else toast.error(message)
  }, [activeRunSlug, patientQuery, runQuery.data])

  async function handleSyncMeasures() {
    try {
      const result = await syncMutation.mutateAsync()
      setActiveRunSlug(result.runSlug)
      const ehrLabel =
        result.patientEhrId != null
          ? `Suno patient id ${result.patientEhrId}`
          : detail.patient.ehrId != null
            ? `Suno patient id ${detail.patient.ehrId}`
            : 'patient'
      toast.success(`Clinical measures sync started for ${ehrLabel}`)
    } catch (e) {
      toast.error(
        e instanceof ApiError ? (e.detail ?? e.title) : 'Failed to start clinical measures sync',
      )
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0">
        <CardTitle>Measures</CardTitle>
        {showSyncClinicalMeasures ? (
          <Button
            size="sm"
            variant="outline"
            disabled={syncMutation.isPending || syncing || detail.patient.ehrId == null}
            onClick={() => void handleSyncMeasures()}
          >
            {syncMutation.isPending || syncing ? <Spinner className="mr-2 size-4" /> : null}
            Sync from EHR
          </Button>
        ) : null}
      </CardHeader>
      <CardContent>
        {syncing ? (
          <p className="text-muted-foreground mb-3 flex items-center gap-2 text-sm">
            <Spinner className="size-4" />
            Syncing from EHR…
          </p>
        ) : null}
        {detail.measures.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No clinical measures on file.
            {detail.patient.ehrId != null ? (
              <>
                {' '}
                Quiver calls{' '}
                <code className="text-xs">
                  GET /v1/patients/{detail.patient.ehrId}/noah-sessions/
                </code>
              </>
            ) : null}
          </p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Observed</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead>Summary</TableHead>
                  <TableHead>Visit</TableHead>
                  <TableHead>Device</TableHead>
                  <TableHead className="w-28 text-right">Source</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {measureRows.map((row) => {
                  if (row.kind === 'rem-session') {
                    const { group } = row
                    const typeName = MEASURE_TYPE_BY_CODE.get('REMS')?.name ?? 'REMS'
                    const multiEar = group.measures.length > 1
                    return (
                      <TableRow key={group.key}>
                        <TableCell className="whitespace-nowrap text-xs">
                          {formatDateTime(group.observedAt)}
                        </TableCell>
                        <TableCell className="text-sm">{typeName}</TableCell>
                        <TableCell className="text-sm">{remSessionClassName(group)}</TableCell>
                        <TableCell className="text-sm">
                          {canPhi ? (
                            remSessionClinicalSummary(group)
                          ) : (
                            <span className="text-muted-foreground text-xs">Restricted</span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs" data-slug={group.visitSlug ?? undefined}>
                          —
                        </TableCell>
                        <TableCell
                          className="text-xs"
                          data-slug={
                            group.measures.find((m) => m.deviceSlug)?.deviceSlug ?? undefined
                          }
                        >
                          {formatRemDeviceSlugs(group)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {group.measures.map((measure) => (
                              <RawPayloadTrigger
                                key={measure.slug}
                                title="Measure raw payload"
                                recordLabel={remEarSourceLabel(measure, multiEar)}
                                recordSlug={measure.slug}
                                rawPayloadAccess={detail.rawPayloadAccess}
                                latestCapture={measure.latestCapture}
                              />
                            ))}
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  }

                  const measure = row.measure
                  const typeName =
                    MEASURE_TYPE_BY_CODE.get(measure.typeCode)?.name ?? measure.typeCode
                  const className =
                    MEASURE_CLASS_BY_CODE.get(measure.classCode)?.name ?? measure.classCode
                  const metadataOnly =
                    canPhi &&
                    measure.typeCode === 'USLG' &&
                    measure.data?.payloadStatus === 'metadata_only'
                  return (
                    <TableRow key={measure.slug} data-slug={measure.slug}>
                      <TableCell className="whitespace-nowrap text-xs">
                        {formatDateTime(measure.observedAt)}
                      </TableCell>
                      <TableCell className="text-sm">{typeName}</TableCell>
                      <TableCell className="text-sm">{className}</TableCell>
                      <TableCell className="text-sm">
                        <div className="flex items-center gap-2">
                          {canPhi ? (
                            measureSummary(measure.data, measure.typeCode)
                          ) : (
                            <span className="text-muted-foreground text-xs">Restricted</span>
                          )}
                          {metadataOnly ? (
                            <Badge variant="secondary" className="text-xs">
                              metadata only
                            </Badge>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs" data-slug={measure.visitSlug ?? undefined}>
                        —
                      </TableCell>
                      <TableCell className="text-xs" data-slug={measure.deviceSlug ?? undefined}>
                        —
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {canPhi && measure.typeCode === 'AUDG' ? (
                            <AudiogramTrigger
                              data={measure.data}
                              description={
                                <>
                                  {typeName}
                                  {measure.observedAt != null
                                    ? ` · ${formatDateTime(measure.observedAt)}`
                                    : null}
                                </>
                              }
                            />
                          ) : null}
                          <RawPayloadTrigger
                            title="Measure raw payload"
                            recordLabel={typeName}
                            recordSlug={measure.slug}
                            rawPayloadAccess={detail.rawPayloadAccess}
                            latestCapture={measure.latestCapture}
                          />
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
            {detail.measures.length >= CDR_PATIENT_DETAIL_MEASURES_LIMIT ? (
              <p className="text-muted-foreground mt-3 text-xs">
                {CDR_PATIENT_DETAIL_MEASURES_LIMIT_MESSAGE}
              </p>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}
