import { BullseyeCalculationsTable } from '@/components/bullseye/BullseyeCalculationsTable'
import { BullseyeChartsPanel } from '@/components/bullseye/BullseyeChartsPanel'
import { useSplitByEar } from '@/components/bullseye/BullseyeEarTableLayout'
import { BullseyeMeasurePicker } from '@/components/bullseye/BullseyeMeasurePicker'
import { BullseyeMeasurementsTable } from '@/components/bullseye/BullseyeMeasurementsTable'
import {
  BullseyeConfigControls,
  DEFAULT_BULLSEYE_CONFIG,
  type BullseyeConfig,
} from '@/components/bullseye/BullseyeConfigControls'
import { BullseyePatientPicker } from '@/components/bullseye/BullseyePatientPicker'
import { useCdrPatient } from '@/hooks/useCdrPatients'
import { useBullseyeComputeMutation } from '@/hooks/useBullseyeCompute'
import { useSessionQuery } from '@/hooks/useSession'
import { isOperatorSession } from '@/lib/platformAdmin'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Loader2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'

export function BullseyeView() {
  const [patientSlug, setPatientSlug] = useState<string | null>(null)
  const [audgMeasureSlug, setAudgMeasureSlug] = useState<string | null>(null)
  const [remsMeasureSlug, setRemsMeasureSlug] = useState<string | null>(null)
  const [operatorConfig, setOperatorConfig] = useState<BullseyeConfig>(DEFAULT_BULLSEYE_CONFIG)
  const { splitByEar, setSplitByEar } = useSplitByEar()

  const sessionQuery = useSessionQuery()
  const showOperatorControls = isOperatorSession(
    sessionQuery.data?.principal,
    sessionQuery.data?.impersonation ?? null,
  )

  const patientQuery = useCdrPatient(patientSlug ?? undefined)
  const computeMutation = useBullseyeComputeMutation()

  const measures = patientQuery.data?.measures ?? []
  const canPhi = patientQuery.data?.rawPayloadAccess === 'granted'

  const selectedAudgData = useMemo(() => {
    if (audgMeasureSlug == null) return null
    return measures.find((m) => m.slug === audgMeasureSlug)?.data ?? null
  }, [audgMeasureSlug, measures])

  useEffect(() => {
    setAudgMeasureSlug(null)
    setRemsMeasureSlug(null)
    computeMutation.reset()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset when patient changes only
  }, [patientSlug])

  useEffect(() => {
    if (operatorConfig.rings !== operatorConfig.breakpoints.length) {
      const breakpoints = [...operatorConfig.breakpoints]
      while (breakpoints.length < operatorConfig.rings) {
        breakpoints.push((breakpoints.length + 1) * 5)
      }
      setOperatorConfig({
        ...operatorConfig,
        breakpoints: breakpoints.slice(0, operatorConfig.rings),
      })
    }
  }, [operatorConfig.rings])

  async function handleCompute() {
    if (patientSlug == null || audgMeasureSlug == null || remsMeasureSlug == null) {
      toast.error('Select a patient and both measures before computing.')
      return
    }
    try {
      await computeMutation.mutateAsync({
        patientSlug,
        audgMeasureSlug,
        remsMeasureSlug,
        ...(showOperatorControls
          ? {
              config: {
                rings: operatorConfig.rings,
                breakpoints: operatorConfig.breakpoints,
                weights: operatorConfig.weights,
              },
            }
          : {}),
      })
    } catch {
      toast.error('Bullseye computation failed.')
    }
  }

  const result = computeMutation.data

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Bullseye Viewer</h1>
          {result != null ? (
            <p className="text-muted-foreground text-sm">
              REIG at <strong>{result.inputLevelDbSpl} dB SPL</strong> presentation level
            </p>
          ) : (
            <p className="text-muted-foreground text-sm">
              Select patient measures to compute REM fitting accuracy.
            </p>
          )}
        </div>
        <Button
          onClick={() => void handleCompute()}
          disabled={
            computeMutation.isPending ||
            patientSlug == null ||
            audgMeasureSlug == null ||
            remsMeasureSlug == null ||
            !canPhi
          }
        >
          {computeMutation.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          Compute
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
            <BullseyeMeasurePicker
              measures={measures}
              audgMeasureSlug={audgMeasureSlug}
              remsMeasureSlug={remsMeasureSlug}
              onAudgMeasureSlugChange={setAudgMeasureSlug}
              onRemsMeasureSlugChange={setRemsMeasureSlug}
            />
          ) : null}
        </CardContent>
      </Card>

      {showOperatorControls ? (
        <BullseyeConfigControls
          config={operatorConfig}
          frequencies={result?.frequencies ?? [250, 500, 1000, 1500, 2000, 3000, 4000, 6000, 8000]}
          onChange={setOperatorConfig}
          title="Operator configuration"
        />
      ) : null}

      {result != null && selectedAudgData != null ? (
        <>
          <BullseyeChartsPanel audgData={selectedAudgData} result={result} />
          <Card>
            <CardContent className="space-y-6 pt-6">
              {result.targetProvenance?.source === 'prior_session' ? (
                <Alert>
                  <AlertTitle>NAL-NL2 targets from prior REM session</AlertTitle>
                  <AlertDescription>
                    NAL-NL2 targets were taken from a prior REM session
                    {result.targetProvenance.priorMeasureDate != null
                      ? ` on ${result.targetProvenance.priorMeasureDate}`
                      : ''}
                    {result.targetProvenance.priorRemMeasureSlug != null
                      ? ` (${result.targetProvenance.priorRemMeasureSlug})`
                      : ''}{' '}
                    because the selected session has aided measurements but no target block at{' '}
                    {result.inputLevelDbSpl} dB SPL.
                  </AlertDescription>
                </Alert>
              ) : null}
              <BullseyeMeasurementsTable
                result={result}
                splitByEar={splitByEar}
                onSplitByEarChange={setSplitByEar}
              />
              <BullseyeCalculationsTable
                result={result}
                splitByEar={splitByEar}
                showHeader={false}
              />
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  )
}
