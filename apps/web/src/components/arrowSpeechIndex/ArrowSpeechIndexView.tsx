import { BullseyeMeasurePicker } from '@/components/bullseye/BullseyeMeasurePicker'
import { BullseyePatientPicker } from '@/components/bullseye/BullseyePatientPicker'
import { useCdrPatient } from '@/hooks/useCdrPatients'
import {
  useArrowSpeechIndexComputeMutation,
  useArrowSpeechIndexPreviewQuery,
} from '@/hooks/useArrowSpeechIndexCompute'
import { ApiError } from '@quiver/api-client'
import type { ArrowSpeechIndexIssue } from '@quiver/types'
import {
  CDR_PATIENT_DETAIL_MEASURES_LIMIT,
  CDR_PATIENT_DETAIL_MEASURES_LIMIT_MESSAGE,
} from '@quiver/types'
import {
  ArrowSpeechIndexCard,
  AsiAudiogramPanel,
} from '@quiver/core-ui/components/arrowSpeechIndex'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

function AsiIssuesAlert({
  issues,
  computeError,
  computeTitle,
}: {
  issues: ArrowSpeechIndexIssue[]
  computeError?: unknown
  computeTitle?: string
}) {
  const visibleIssues = issues.filter((i) => i.severity !== 'info')
  return (
    <div className="space-y-2">
      {visibleIssues.map((issue, index) => (
        <Alert
          key={`${issue.code}-${issue.condition ?? 'global'}-${index}`}
          variant={issue.severity === 'error' ? 'destructive' : 'default'}
        >
          <AlertTitle>{issue.severity === 'error' ? 'Data gap' : 'Note'}</AlertTitle>
          <AlertDescription>{issue.message}</AlertDescription>
        </Alert>
      ))}
      {issues
        .filter((i) => i.severity === 'info')
        .map((issue, index) => (
          <Alert key={`info-${index}`}>
            <AlertDescription>{issue.message}</AlertDescription>
          </Alert>
        ))}
      {computeError != null ? (
        <Alert variant="destructive">
          <AlertTitle>{computeTitle ?? 'Unable to compute'}</AlertTitle>
          <AlertDescription>
            {computeError instanceof ApiError
              ? (computeError.detail ?? computeError.title)
              : 'An error occurred while computing Arrow Speech Index.'}
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}

export function ArrowSpeechIndexView() {
  const [searchParams] = useSearchParams()
  const patientFromUrl = searchParams.get('patient')
  const [patientSlug, setPatientSlug] = useState<string | null>(null)
  const [audgMeasureSlug, setAudgMeasureSlug] = useState<string | null>(null)
  const [remsMeasureSlug, setRemsMeasureSlug] = useState<string | null>(null)

  const patientQuery = useCdrPatient(patientSlug ?? undefined)
  const computeMutation = useArrowSpeechIndexComputeMutation()

  const measures = patientQuery.data?.measures ?? []
  const canPhi = patientQuery.data?.rawPayloadAccess === 'granted'

  const previewRequest =
    patientSlug != null && audgMeasureSlug != null && remsMeasureSlug != null
      ? { patientSlug, audgMeasureSlug, remsMeasureSlug }
      : null

  const previewQuery = useArrowSpeechIndexPreviewQuery(previewRequest, canPhi)

  useEffect(() => {
    if (patientFromUrl != null && patientFromUrl.length > 0) {
      setPatientSlug(decodeURIComponent(patientFromUrl))
    }
  }, [patientFromUrl])

  useEffect(() => {
    setAudgMeasureSlug(null)
    setRemsMeasureSlug(null)
    computeMutation.reset()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset when patient changes only
  }, [patientSlug])

  useEffect(() => {
    computeMutation.reset()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset when measure selection changes
  }, [audgMeasureSlug, remsMeasureSlug])

  async function handleCompute() {
    if (patientSlug == null || audgMeasureSlug == null || remsMeasureSlug == null) return
    await computeMutation.mutateAsync({
      patientSlug,
      audgMeasureSlug,
      remsMeasureSlug,
    })
  }

  const preview = previewQuery.data
  const computeResult = computeMutation.data
  const showScore = computeResult != null

  const selectedAudgMeasure = measures.find((m) => m.slug === audgMeasureSlug)
  const audgData = selectedAudgMeasure?.data

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Arrow Speech Index</h1>
          {showScore ? (
            <p className="text-muted-foreground text-sm">
              Arrow Speech Index (one-third-octave) at{' '}
              <strong>{computeResult.inputLevelDbSpl} dB SPL</strong> REM context — strict ANSI
              octave SII shown as secondary reference
            </p>
          ) : preview != null ? (
            <p className="text-muted-foreground text-sm">
              {preview.canCompute
                ? 'Ready to compute Arrow Speech Index scores.'
                : 'Select measures with a valid audiogram to compute scores.'}
            </p>
          ) : (
            <p className="text-muted-foreground text-sm">
              Select patient measures to compute speech intelligibility scores.
            </p>
          )}
        </div>
        <Button
          onClick={() => void handleCompute()}
          disabled={
            computeMutation.isPending ||
            previewQuery.isFetching ||
            patientSlug == null ||
            audgMeasureSlug == null ||
            remsMeasureSlug == null ||
            !canPhi ||
            preview?.canCompute === false
          }
        >
          {computeMutation.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          Compute scores
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Patient & measures</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <BullseyePatientPicker patientSlug={patientSlug} onPatientSlugChange={setPatientSlug} />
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
            <p className="text-muted-foreground text-sm">Loading measure preview…</p>
          ) : null}
          {previewQuery.isError ? (
            <p className="text-destructive text-sm">
              {previewQuery.error instanceof ApiError
                ? (previewQuery.error.detail ?? previewQuery.error.title)
                : 'Could not load preview.'}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {preview != null ? (
        <AsiIssuesAlert
          issues={preview.issues}
          computeError={computeMutation.isError ? computeMutation.error : undefined}
          computeTitle={
            computeMutation.error instanceof ApiError
              ? computeMutation.error.title
              : 'Unable to compute Arrow Speech Index'
          }
        />
      ) : null}

      {showScore && computeResult != null ? (
        <>
          <ArrowSpeechIndexCard result={computeResult} />
          {audgData != null ? (
            <AsiAudiogramPanel audgData={audgData} computeResult={computeResult} />
          ) : null}
        </>
      ) : null}

      {preview != null && !showScore && preview.canCompute ? (
        <Alert>
          <AlertTitle>Preview loaded</AlertTitle>
          <AlertDescription>
            Audiogram and REM data are available. Click Compute scores to calculate unaided,
            aided-to-target, and actual-aided SII scores.
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}
