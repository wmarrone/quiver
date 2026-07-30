import { ArchimedesDifficultyDialog } from '@/components/archimedes/ArchimedesDifficultyDialog'
import { ArchimedesDriverPanels } from '@/components/archimedes/ArchimedesDriverPanels'
import { type ArchimedesDifficulty } from '@/components/archimedes/ArchimedesLeverRow'
import { ArchimedesLeverCompareMatrix } from '@/components/archimedes/ArchimedesLeverCompareMatrix'
import { ArchimedesMethodDetails } from '@/components/archimedes/ArchimedesMethodDetails'
import {
  ArchimedesProjectionChart,
  type ArchimedesChartMode,
} from '@/components/archimedes/ArchimedesProjectionChart'
import { ArchimedesScenarioCompareTable } from '@/components/archimedes/ArchimedesScenarioCompareTable'
import { ArchimedesScenarioGrid } from '@/components/archimedes/ArchimedesScenarioGrid'
import { ArchimedesScenarioMetricCards } from '@/components/archimedes/ArchimedesScenarioMetricCards'
import { ArchimedesTrendDialog } from '@/components/archimedes/ArchimedesTrendDialog'
import {
  getArchimedesTrendChart,
  type ArchimedesTrendMetricKey,
} from '@/components/archimedes/archimedesTrends'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@quiver/core-ui/components/ui/toggle-group'
import { TooltipProvider } from '@quiver/core-ui/components/ui/tooltip'
import type {
  ArchimedesInputs,
  ArchimedesLeverKey,
  ArchimedesMetaResponse,
  ArchimedesScenarioInput,
  ArchimedesSimulateResponse,
  ArchimedesThroughputSource,
  VcpPlannerActualsResponse,
} from '@quiver/types'
import { Settings2Icon } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export type LeverEditKey = ArchimedesLeverKey | 'tpaEnabled' | 'usedHours'

const PLAN_HORIZONS = [12, 24, 36, 60] as const

export type ArchimedesWorkspaceProps = {
  title: string
  description: string
  subtitle?: ReactNode
  headerExtra?: ReactNode
  meta: ArchimedesMetaResponse
  base: ArchimedesInputs
  difficulty: Record<ArchimedesLeverKey, ArchimedesDifficulty>
  onDifficultyChange: (key: ArchimedesLeverKey, value: ArchimedesDifficulty) => void
  onDifficultyReset: () => void
  scenarios: ArchimedesScenarioInput[]
  onAddScenario: () => void
  onDeleteScenario: (id: string) => void
  onDuplicateScenario: (id: string) => void
  onRenameScenario: (id: string, name: string) => void
  onChangeScenarioColor: (id: string, color: string) => void
  onEditValue: (targetId: string, key: LeverEditKey, value: number | boolean) => void
  onResetScenarioVal: (id: string, key: LeverEditKey) => void
  onDeclineIsAnnualChange: (annual: boolean) => void
  onCreateScenarioFromLever: (key: ArchimedesLeverKey, sourceId: string) => void
  /** Per-source levers already at their bound — improving them would create a no-op scenario. */
  noopLeverKeysBySource?: ReadonlyMap<string, ReadonlySet<ArchimedesLeverKey>>
  projectionMonths: 12 | 24 | 36 | 60
  onProjectionMonthsChange: (months: 12 | 24 | 36 | 60) => void
  tornadoPct: 5 | 10 | 20
  onTornadoPctChange: (pct: 5 | 10 | 20) => void
  chartMode: ArchimedesChartMode
  onChartModeChange: (mode: ArchimedesChartMode) => void
  showDifficulty: boolean
  onShowDifficultyChange: (open: boolean) => void
  simData: ArchimedesSimulateResponse | undefined
  simLoading: boolean
  simFetching: boolean
  simError: Error | null
  /** Lever keys locked on Current Numbers (Planner). */
  lockedKeys?: ArchimedesLeverKey[]
  /** Org actuals with monthly series for trend dialogs (Planner only). */
  actuals?: VcpPlannerActualsResponse | null
  /** Planner shows Current Actuals + Max Utilization system rows. */
  mode?: 'calculator' | 'planner'
  throughputSource?: ArchimedesThroughputSource
}

export function ArchimedesWorkspace({
  title,
  description,
  subtitle,
  headerExtra,
  meta,
  base,
  difficulty,
  onDifficultyChange,
  onDifficultyReset,
  scenarios,
  onAddScenario,
  onDeleteScenario,
  onDuplicateScenario,
  onRenameScenario,
  onChangeScenarioColor,
  onEditValue,
  onResetScenarioVal,
  onDeclineIsAnnualChange: _onDeclineIsAnnualChange,
  onCreateScenarioFromLever,
  noopLeverKeysBySource,
  projectionMonths,
  onProjectionMonthsChange,
  tornadoPct,
  onTornadoPctChange,
  chartMode,
  onChartModeChange,
  showDifficulty,
  onShowDifficultyChange,
  simData,
  simLoading,
  simFetching,
  simError,
  lockedKeys,
  actuals = null,
  mode = 'calculator',
  throughputSource: _throughputSource = 'hours',
}: ArchimedesWorkspaceProps) {
  const [activeTrendKey, setActiveTrendKey] = useState<ArchimedesTrendMetricKey | null>(null)
  const scenarioDockRef = useRef<HTMLDivElement>(null)
  const [scenarioDockHeight, setScenarioDockHeight] = useState(0)
  const [scenarioDockLeft, setScenarioDockLeft] = useState(0)

  const isPlanner = mode === 'planner'

  const levers = meta.levers
  const diffLabels = meta.diffLabels

  const activeTrend =
    activeTrendKey != null && actuals != null
      ? getArchimedesTrendChart(activeTrendKey, actuals)
      : null

  // Float the scenario dock above the window bottom, inset by the left nav rail width.
  useEffect(() => {
    const gap = document.querySelector<HTMLElement>('[data-slot="sidebar-gap"]')
    if (gap == null) {
      setScenarioDockLeft(0)
      return
    }
    const update = () => setScenarioDockLeft(gap.getBoundingClientRect().width)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(gap)
    return () => ro.disconnect()
  }, [])

  useLayoutEffect(() => {
    const el = scenarioDockRef.current
    if (el == null) return
    const update = () => setScenarioDockHeight(el.getBoundingClientRect().height)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return (
    <TooltipProvider>
      <div
        className="flex min-h-0 flex-1 flex-col gap-5"
        style={scenarioDockHeight > 0 ? { paddingBottom: scenarioDockHeight + 16 } : undefined}
      >
        <ArchimedesDifficultyDialog
          open={showDifficulty}
          onOpenChange={onShowDifficultyChange}
          levers={levers}
          difficulty={difficulty}
          diffLabels={diffLabels}
          onChange={onDifficultyChange}
          onReset={onDifficultyReset}
        />

        <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
              <ArchimedesMethodDetails />
            </div>
            <p className="text-muted-foreground mt-1 max-w-2xl text-sm">{description}</p>
            {subtitle != null ? (
              <p className="text-muted-foreground mt-1 text-xs">{subtitle}</p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {headerExtra}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onShowDifficultyChange(true)}
            >
              <Settings2Icon className="size-3.5" />
              Difficulty settings
            </Button>
          </div>
        </header>

        {simError != null ? (
          <Alert variant="destructive">
            <AlertTitle>Simulation failed</AlertTitle>
            <AlertDescription>{simError.message}</AlertDescription>
          </Alert>
        ) : null}

        {simData != null ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold tracking-tight">Results</h2>
              <div className="flex items-center gap-2">
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={String(projectionMonths)}
                  onValueChange={(v) => {
                    const n = Number.parseInt(v, 10)
                    if (n === 12 || n === 24 || n === 36 || n === 60) onProjectionMonthsChange(n)
                  }}
                  aria-label="Projection horizon"
                >
                  {PLAN_HORIZONS.map((m) => (
                    <ToggleGroupItem key={m} value={String(m)}>
                      {m} mo
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                {simFetching ? <Spinner className="size-4" /> : null}
              </div>
            </div>

            <ArchimedesScenarioMetricCards
              data={simData}
              horizonMonths={projectionMonths}
              mode={mode}
            />

            <ArchimedesDriverPanels data={simData} horizonMonths={projectionMonths} mode={mode} />

            <ArchimedesScenarioCompareTable
              data={simData}
              base={base}
              scenarios={scenarios}
              horizonMonths={projectionMonths}
              mode={mode}
              showActualsRow={isPlanner && actuals != null}
            />

            <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
              <div className="min-w-0 xl:col-span-1">
                <ArchimedesProjectionChart
                  data={simData}
                  chartMode={chartMode}
                  onChartModeChange={onChartModeChange}
                  mode={mode}
                />
              </div>
              <div className="min-w-0 xl:col-span-2">
                <ArchimedesLeverCompareMatrix
                  data={simData}
                  tornadoPct={tornadoPct}
                  onTornadoPctChange={onTornadoPctChange}
                  diffLabels={diffLabels}
                  onCreateScenarioFromLever={onCreateScenarioFromLever}
                  noopLeverKeysBySource={noopLeverKeysBySource}
                  mode={mode}
                />
              </div>
            </div>
          </div>
        ) : simLoading ? (
          <div className="flex items-center justify-center gap-2 py-20">
            <Spinner className="size-5" />
            <span className="text-muted-foreground text-sm">Running simulation…</span>
          </div>
        ) : null}

        {createPortal(
          <TooltipProvider>
            <div
              ref={scenarioDockRef}
              className="bg-background/95 border-primary fixed bottom-0 right-0 z-40 border-t-4 px-4 pb-4 pt-3 shadow-[0_-10px_28px_rgba(0,0,0,0.16)] backdrop-blur-sm sm:px-6 sm:pb-6"
              style={{ left: scenarioDockLeft }}
            >
              <ArchimedesScenarioGrid
                base={base}
                scenarios={scenarios}
                onAddScenario={onAddScenario}
                onDeleteScenario={onDeleteScenario}
                onDuplicateScenario={onDuplicateScenario}
                onRenameScenario={onRenameScenario}
                onChangeScenarioColor={onChangeScenarioColor}
                onEditValue={onEditValue}
                onResetScenarioVal={onResetScenarioVal}
                simFetching={simFetching}
                mode={mode}
                lockedKeys={lockedKeys}
              />
            </div>
          </TooltipProvider>,
          document.body,
        )}

        {activeTrend != null ? (
          <ArchimedesTrendDialog
            open={activeTrendKey != null}
            onOpenChange={(open) => {
              if (!open) setActiveTrendKey(null)
            }}
            title={activeTrend.title}
            description={activeTrend.description}
            data={activeTrend.data}
            valueLabel={activeTrend.valueLabel}
            secondaryValueLabel={activeTrend.secondaryValueLabel}
            secondaryFormatTooltipValue={activeTrend.secondaryFormatTooltipValue}
            secondarySharesLeftAxis={activeTrend.secondarySharesLeftAxis}
          />
        ) : null}
      </div>
    </TooltipProvider>
  )
}
