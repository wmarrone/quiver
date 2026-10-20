import { BullseyeCalculationsTable } from '@/components/bullseye/BullseyeCalculationsTable'
import { BullseyeAsiResultsPanel } from '@/components/bullseye/BullseyeAsiResultsPanel'
import { BullseyeChartsPanel } from '@/components/bullseye/BullseyeChartsPanel'
import { previewToDisplayResult } from '@/components/bullseye/bullseyeDisplayUtils'
import { useSplitByEar } from '@/components/bullseye/BullseyeEarTableLayout'
import { BullseyeIssuesAlert } from '@/components/bullseye/BullseyeIssuesAlert'
import { BullseyeMeasurePicker } from '@/components/bullseye/BullseyeMeasurePicker'
import { BullseyeMeasurementsTable } from '@/components/bullseye/BullseyeMeasurementsTable'
import {
  BullseyeConfigControls,
  type BullseyeConfig,
} from '@/components/bullseye/BullseyeConfigControls'
import { chartToConfig } from '@/components/bullseye/bullseyeConfigState'
import { toApiWeights } from '@/components/bullseye/bullseyeWeightUtils'
import { BullseyePatientPicker } from '@/components/bullseye/BullseyePatientPicker'
import { ClinicalPracticeGate } from '@/components/clinical/ClinicalPracticeGate'
import { useCdrPatient } from '@/hooks/useCdrPatients'
import { useArrowSpeechIndexComputeMutation } from '@/hooks/useArrowSpeechIndexCompute'
import {
  useBullseyeComputeMutation,
  useBullseyeDefaultsQuery,
  useBullseyePreviewQuery,
} from '@/hooks/useBullseyeCompute'
import { useSessionQuery } from '@/hooks/useSession'
import { isOperatorSession } from '@/lib/platformAdmin'
import { ApiError } from '@quiver/api-client'
import type { BullseyeComputeResponse } from '@quiver/types'
import {
  CDR_PATIENT_DETAIL_MEASURES_LIMIT,
  CDR_PATIENT_DETAIL_MEASURES_LIMIT_MESSAGE,
} from '@quiver/types'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

export function BullseyeView() {
  const [searchParams] = useSearchParams()
  const patientFromUrl = searchParams.get('patient')
  const [patientSlug, setPatientSlug] = useState<string | null>(null)
  const [audgMeasureSlug, setAudgMeasureSlug] = useState<string | null>(null)
  const [remsMeasureSlug, setRemsMeasureSlug] = useState<string | null>(null)
  const [operatorConfig, setOperatorConfig] = useState<BullseyeConfig | null>(null)
  const { splitByEar, setSplitByEar } = useSplitByEar()

  const defaultsQuery = useBullseyeDefaultsQuery()
  const sessionQuery = useSessionQuery()
  const showOperatorControls = isOperatorSession(
    sessionQuery.data?.principal,
    sessionQuery.data?.impersonation ?? null,
  )

  const patientQuery = useCdrPatient(patientSlug ?? undefined)
  const computeMutation = useBullseyeComputeMutation()
  const asiComputeMutation = useArrowSpeechIndexComputeMutation()

  const livePatient = patientQuery.data?.kind === 'patient' ? patientQuery.data : null
  const measures = livePatient?.measures ?? []
  const canPhi = livePatient?.rawPayloadAccess === 'granted'

  const previewRequest =
    patientSlug != null && audgMeasureSlug != null && remsMeasureSlug != null
      ? { patientSlug, audgMeasureSlug, remsMeasureSlug }
      : null

  const previewQuery = useBullseyePreviewQuery(previewRequest, canPhi)

  const selectedAudgData = useMemo(() => {
    if (audgMeasureSlug == null) return null
    return measures.find((m) => m.slug === audgMeasureSlug)?.data ?? null
  }, [audgMeasureSlug, measures])
  const preview = previewQuery.data
  const asiCanCompute =
    preview != null
      ? (['left', 'right'] as const).some((ear) =>
          Object.values(preview.measurements.audiogram[ear]).some((value) => value != null),
        )
      : selectedAudgData != null

  useEffect(() => {
    if (patientFromUrl != null && patientFromUrl.length > 0) {
      setPatientSlug(decodeURIComponent(patientFromUrl))
    }
  }, [patientFromUrl])

  useEffect(() => {
    setAudgMeasureSlug(null)
    setRemsMeasureSlug(null)
    computeMutation.reset()
    asiComputeMutation.reset()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset when patient changes only
  }, [patientSlug])

  useEffect(() => {
    computeMutation.reset()
    asiComputeMutation.reset()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset when measure selection changes
  }, [audgMeasureSlug, remsMeasureSlug])

  useEffect(() => {
    if (operatorConfig != null || defaultsQuery.data == null) return
    setOperatorConfig(chartToConfig(defaultsQuery.data.chart))
  }, [defaultsQuery.data, operatorConfig])

  async function handleCompute() {
    if (patientSlug == null || audgMeasureSlug == null || remsMeasureSlug == null) {
      return
    }
    const request = {
      patientSlug,
      audgMeasureSlug,
      remsMeasureSlug,
      ...(showOperatorControls && operatorConfig != null
        ? {
            config: {
              rings: operatorConfig.rings,
              breakpoints: operatorConfig.breakpoints,
              weights: toApiWeights(operatorConfig.weights),
            },
          }
        : {}),
    }
    const computations: Promise<unknown>[] = []
    if (preview?.canCompute === true) {
      computations.push(computeMutation.mutateAsync(request))
    }
    if (asiCanCompute) {
      computations.push(
        asiComputeMutation.mutateAsync({ patientSlug, audgMeasureSlug, remsMeasureSlug }),
      )
    }
    await Promise.allSettled(computations)
  }

  const computeResult = computeMutation.data
  const asiComputeResult = asiComputeMutation.data
  const computeFailed = computeMutation.isError
  const computeError = computeMutation.error

  const displayResult: BullseyeComputeResponse | null = useMemo(() => {
    if (computeResult != null) return computeResult
    if (preview != null) return previewToDisplayResult(preview)
    return null
  }, [computeResult, preview])

  const showScore = computeResult != null
  const showMeasurementPanel =
    displayResult != null && selectedAudgData != null && (preview != null || computeResult != null)

  const computeErrorTitle =
    computeError instanceof ApiError ? computeError.title : 'Unable to compute bullseye score'

  return (
    <ClinicalPracticeGate>
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Bullseye Viewer</h1>
            {showScore && computeResult != null ? (
              <p className="text-muted-foreground text-sm">
                REIG at <strong>{computeResult.inputLevelDbSpl} dB SPL</strong> presentation level
              </p>
            ) : preview != null ? (
              <p className="text-muted-foreground text-sm">
                REM data at <strong>{preview.inputLevelDbSpl} dB SPL</strong>
                {preview.canCompute || asiCanCompute
                  ? ' — ready to compute'
                  : ' — score not available'}
              </p>
            ) : (
              <p className="text-muted-foreground text-sm">
                Select patient measures to load REM data and compute fitting accuracy.
              </p>
            )}
          </div>
          <Button
            onClick={() => void handleCompute()}
            disabled={
              computeMutation.isPending ||
              asiComputeMutation.isPending ||
              previewQuery.isFetching ||
              patientSlug == null ||
              audgMeasureSlug == null ||
              remsMeasureSlug == null ||
              !canPhi ||
              !(preview != null && (preview.canCompute || asiCanCompute))
            }
          >
            {computeMutation.isPending || asiComputeMutation.isPending ? (
              <Spinner className="mr-2 size-4" />
            ) : null}
            Compute score
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Patient & measures</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <BullseyePatientPicker patientSlug={patientSlug} onPatientSlugChange={setPatientSlug} />
            {livePatient?.noahPatientNotice === 'deleted_in_noah' ? (
              <p className="text-sm font-medium">Patient deleted in Noah</p>
            ) : null}
            {patientSlug != null && patientQuery.isLoading ? (
              <p className="text-muted-foreground text-sm">Loading patient…</p>
            ) : null}
            {patientSlug != null && !canPhi ? (
              <p className="text-destructive text-sm">PHI access is required to view measures.</p>
            ) : null}
            {patientSlug != null && canPhi ? (
              <>
                <BullseyeMeasurePicker
                  measures={measures}
                  audgMeasureSlug={audgMeasureSlug}
                  remsMeasureSlug={remsMeasureSlug}
                  onAudgMeasureSlugChange={setAudgMeasureSlug}
                  onRemsMeasureSlugChange={setRemsMeasureSlug}
                />
                {measures.length >= CDR_PATIENT_DETAIL_MEASURES_LIMIT ? (
                  <p className="text-muted-foreground text-xs">
                    {CDR_PATIENT_DETAIL_MEASURES_LIMIT_MESSAGE}
                  </p>
                ) : null}
              </>
            ) : null}
            {previewQuery.isFetching && previewRequest != null ? (
              <p className="text-muted-foreground text-sm">Loading REM measurements…</p>
            ) : null}
            {previewQuery.isError ? (
              <p className="text-destructive text-sm">
                {previewQuery.error instanceof ApiError
                  ? (previewQuery.error.detail ?? previewQuery.error.title)
                  : 'Could not load REM preview.'}
              </p>
            ) : null}
          </CardContent>
        </Card>

        {showOperatorControls ? (
          defaultsQuery.isError ? (
            <p className="text-destructive text-sm">Could not load the default chart.</p>
          ) : operatorConfig == null || defaultsQuery.data == null ? (
            <p className="text-muted-foreground text-sm">Loading default chart…</p>
          ) : (
            <BullseyeConfigControls
              config={operatorConfig}
              seed={defaultsQuery.data.chart}
              frequencies={
                displayResult?.frequencies ?? [250, 500, 1000, 1500, 2000, 3000, 4000, 6000, 8000]
              }
              onChange={setOperatorConfig}
              title="Operator configuration"
            />
          )
        ) : null}

        {showMeasurementPanel && displayResult != null && selectedAudgData != null ? (
          <>
            <BullseyeIssuesAlert
              preview={preview}
              computeError={computeFailed ? computeError : undefined}
              computeTitle={computeFailed ? computeErrorTitle : undefined}
            />

            {!showScore ? (
              <Alert>
                <AlertTitle>Measurements preview</AlertTitle>
                <AlertDescription>
                  Audiogram and REM values below are from the selected measures. Compute score when
                  NAL targets and actual REIG are complete enough to run the bullseye algorithm.
                </AlertDescription>
              </Alert>
            ) : null}

            <BullseyeChartsPanel
              audgData={selectedAudgData}
              result={displayResult}
              showBullseyeChart={showScore}
            />

            <Card>
              <CardContent className="space-y-6 pt-6">
                {displayResult.targetProvenance?.source === 'prior_session' ? (
                  <Alert>
                    <AlertTitle>NAL-NL2 targets from prior REM session</AlertTitle>
                    <AlertDescription>
                      NAL-NL2 targets were taken from a prior REM session
                      {displayResult.targetProvenance.priorMeasureDate != null
                        ? ` on ${displayResult.targetProvenance.priorMeasureDate}`
                        : ''}{' '}
                      because the selected session has aided measurements but no target block at{' '}
                      {displayResult.inputLevelDbSpl} dB SPL.
                    </AlertDescription>
                  </Alert>
                ) : null}
                <BullseyeMeasurementsTable
                  result={displayResult}
                  splitByEar={splitByEar}
                  onSplitByEarChange={setSplitByEar}
                />
                {showScore ? (
                  <BullseyeCalculationsTable
                    result={displayResult}
                    splitByEar={splitByEar}
                    showHeader={false}
                  />
                ) : null}
              </CardContent>
            </Card>
          </>
        ) : null}

        {selectedAudgData != null && (asiComputeResult != null || asiComputeMutation.isError) ? (
          <BullseyeAsiResultsPanel
            audgData={selectedAudgData}
            result={asiComputeResult}
            error={asiComputeMutation.isError ? asiComputeMutation.error : undefined}
            isLoading={asiComputeMutation.isPending}
          />
        ) : null}
      </div>
    </ClinicalPracticeGate>
  )
}
