import { BullseyeCalculationsTable } from '@/components/bullseye/BullseyeCalculationsTable'
import { BullseyeChartsPanel } from '@/components/bullseye/BullseyeChartsPanel'
import {
  DEFAULT_BULLSEYE_CONFIG,
  type BullseyeConfig,
} from '@/components/bullseye/BullseyeConfigControls'
import { BULLSEYE_STANDARD_FREQUENCIES } from '@/components/bullseye/bullseyeTableUtils'
import { BullseyeEditableMeasurementsTable } from '@/components/bullseye/simulator/BullseyeEditableMeasurementsTable'
import {
  BullseyeSimulatorConfigDialog,
  formatSimulatorConfigSummary,
} from '@/components/bullseye/simulator/BullseyeSimulatorConfigDialog'
import {
  defaultBullseyeSimulatorState,
  resolveSimulatorMeasurements,
  type ActualReigEntryMode,
  type BullseyeSimulatorState,
} from '@/components/bullseye/simulator/bullseyeSimulatorState'
import { useBullseyeSimulateMutation } from '@/hooks/useBullseyeCompute'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent } from '@quiver/core-ui/components/ui/card'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Loader2, Settings2 } from 'lucide-react'
import { useEffect, useState } from 'react'

const ENTRY_MODE_OPTIONS: Array<{ value: ActualReigEntryMode; label: string }> = [
  { value: 'direct', label: 'Enter REIG directly' },
  { value: 'components', label: 'Calculate from components' },
]

export function BullseyeSimulatorView() {
  const [simulatorState, setSimulatorState] = useState<BullseyeSimulatorState>(
    defaultBullseyeSimulatorState(),
  )
  const [config, setConfig] = useState<BullseyeConfig>(DEFAULT_BULLSEYE_CONFIG)
  const [configOpen, setConfigOpen] = useState(false)
  const simulateMutation = useBullseyeSimulateMutation()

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
      simulateMutation.mutate({
        measurements: resolveSimulatorMeasurements(simulatorState),
        config: {
          rings: config.rings,
          breakpoints: config.breakpoints,
          weights: config.weights,
        },
      })
    }, 300)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce state + config
  }, [simulatorState, config])

  const result = simulateMutation.data
  const isLoading = simulateMutation.isPending
  const chartMeasurements = resolveSimulatorMeasurements(simulatorState)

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
                <Loader2 className="size-3 animate-spin" />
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

      <Card>
        <CardContent className="pt-6">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <Label className="text-sm font-medium">Actual REIG entry</Label>
            <div className="flex flex-wrap gap-2">
              {ENTRY_MODE_OPTIONS.map((option) => (
                <Button
                  key={option.value}
                  type="button"
                  size="sm"
                  variant={
                    simulatorState.actualReigEntryMode === option.value ? 'default' : 'outline'
                  }
                  onClick={() =>
                    setSimulatorState({ ...simulatorState, actualReigEntryMode: option.value })
                  }
                >
                  {option.label}
                </Button>
              ))}
            </div>
          </div>
          <BullseyeEditableMeasurementsTable
            frequencies={[...BULLSEYE_STANDARD_FREQUENCIES]}
            state={simulatorState}
            weights={config.weights}
            result={result ?? null}
            onStateChange={setSimulatorState}
            onWeightsChange={updateWeights}
          />
        </CardContent>
      </Card>

      {result != null ? (
        <Card>
          <CardContent className={isLoading ? 'pt-6 opacity-60' : 'pt-6'}>
            <BullseyeCalculationsTable result={result} />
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
