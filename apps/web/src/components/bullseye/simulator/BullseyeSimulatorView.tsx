import { BullseyeCalculationsTable } from '@/components/bullseye/BullseyeCalculationsTable'
import { BullseyeAsiResultsPanel } from '@/components/bullseye/BullseyeAsiResultsPanel'
import { BullseyeChartsPanel } from '@/components/bullseye/BullseyeChartsPanel'
import { buildAudgFromEarFreqMap } from '@/components/bullseye/bullseyeAudgUtils'
import { useSplitByEar } from '@/components/bullseye/BullseyeEarTableLayout'
import {
  DEFAULT_BULLSEYE_CONFIG,
  type BullseyeConfig,
} from '@/components/bullseye/BullseyeConfigControls'
import { toApiWeights } from '@/components/bullseye/bullseyeWeightUtils'
import { BULLSEYE_STANDARD_FREQUENCIES } from '@/components/bullseye/bullseyeTableUtils'
import { BullseyeEditableMeasurementsTable } from '@/components/bullseye/simulator/BullseyeEditableMeasurementsTable'
import {
  BullseyeSimulatorConfigDialog,
  formatSimulatorConfigSummary,
} from '@/components/bullseye/simulator/BullseyeSimulatorConfigDialog'
import {
  defaultBullseyeSimulatorState,
  resolveSimulatorMeasurements,
  type BullseyeSimulatorState,
} from '@/components/bullseye/simulator/bullseyeSimulatorState'
import { useArrowSpeechIndexSimulateMutation } from '@/hooks/useArrowSpeechIndexCompute'
import { useBullseyeSimulateMutation } from '@/hooks/useBullseyeCompute'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { Card, CardContent } from '@quiver/core-ui/components/ui/card'
import { Settings2 } from 'lucide-react'
import { useEffect, useState } from 'react'

export function BullseyeSimulatorView() {
  const [simulatorState, setSimulatorState] = useState<BullseyeSimulatorState>(
    defaultBullseyeSimulatorState(),
  )
  const [config, setConfig] = useState<BullseyeConfig>(DEFAULT_BULLSEYE_CONFIG)
  const [configOpen, setConfigOpen] = useState(false)
  const { splitByEar, setSplitByEar } = useSplitByEar()
  const simulateMutation = useBullseyeSimulateMutation()
  const asiSimulateMutation = useArrowSpeechIndexSimulateMutation()

  useEffect(() => {
    if (config.rings !== config.breakpoints.length) {
      const breakpoints = [...config.breakpoints]
      while (breakpoints.length < config.rings) {
        breakpoints.push((breakpoints.length + 1) * 5)
      }
      setConfig({ ...config, breakpoints: breakpoints.slice(0, config.rings) })
    }
  }, [config.rings])

  useEffect(() => {
    const timer = setTimeout(() => {
      const measurements = resolveSimulatorMeasurements(simulatorState)
      simulateMutation.mutate({
        measurements,
        config: {
          rings: config.rings,
          breakpoints: config.breakpoints,
          weights: toApiWeights(config.weights),
        },
      })
      asiSimulateMutation.mutate({ measurements })
    }, 300)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce state + config
  }, [simulatorState, config])

  const result = simulateMutation.data
  const asiResult = asiSimulateMutation.data
  const isLoading = simulateMutation.isPending || asiSimulateMutation.isPending
  const chartMeasurements = resolveSimulatorMeasurements(simulatorState)
  const asiAudgData = buildAudgFromEarFreqMap(chartMeasurements.audiogram)

  function updateWeights(weights: Record<string, number>) {
    setConfig({ ...config, weights })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Bullseye Simulator</h1>
          <p className="text-muted-foreground text-sm">
            {result != null ? (
              <>
                REIG at <strong>{result.inputLevelDbSpl} dB SPL</strong> presentation level
              </>
            ) : (
              'Enter REIG measurements to explore fitting accuracy.'
            )}
            {isLoading ? (
              <span className="ml-2 inline-flex items-center gap-1">
                <Spinner className="size-3" />
                Computing…
              </span>
            ) : null}
          </p>
        </div>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <p className="text-muted-foreground text-xs">{formatSimulatorConfigSummary(config)}</p>
          <Button variant="outline" size="sm" onClick={() => setConfigOpen(true)}>
            <Settings2 className="mr-2 size-4" />
            Configure
          </Button>
        </div>
      </div>

      {result != null ? (
        <BullseyeChartsPanel
          measurements={chartMeasurements}
          result={result}
          isLoading={isLoading}
        />
      ) : null}

      {asiResult != null || asiSimulateMutation.isError ? (
        <BullseyeAsiResultsPanel
          audgData={asiAudgData}
          result={asiResult}
          error={asiSimulateMutation.isError ? asiSimulateMutation.error : undefined}
          isLoading={asiSimulateMutation.isPending}
        />
      ) : null}

      <Card>
        <CardContent className="pt-6">
          <BullseyeEditableMeasurementsTable
            frequencies={[...BULLSEYE_STANDARD_FREQUENCIES]}
            state={simulatorState}
            weights={config.weights}
            result={result ?? null}
            onStateChange={setSimulatorState}
            onWeightsChange={updateWeights}
            splitByEar={splitByEar}
            onSplitByEarChange={setSplitByEar}
            calculateReig={simulatorState.actualReigEntryMode === 'components'}
            onCalculateReigChange={(checked) =>
              setSimulatorState({
                ...simulatorState,
                actualReigEntryMode: checked ? 'components' : 'direct',
              })
            }
          />
        </CardContent>
      </Card>

      {result != null ? (
        <Card>
          <CardContent className={isLoading ? 'pt-6 opacity-60' : 'pt-6'}>
            <BullseyeCalculationsTable result={result} splitByEar={splitByEar} showHeader={false} />
          </CardContent>
        </Card>
      ) : null}

      <BullseyeSimulatorConfigDialog
        open={configOpen}
        onOpenChange={setConfigOpen}
        config={config}
        onSave={setConfig}
      />
    </div>
  )
}
