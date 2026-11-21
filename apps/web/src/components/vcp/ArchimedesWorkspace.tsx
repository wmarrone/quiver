import { ArchimedesActualsPanel } from '@/components/vcp/ArchimedesActualsPanel'
import { ArchimedesDifficultyDialog } from '@/components/vcp/ArchimedesDifficultyDialog'
import { ArchimedesDriverPanels } from '@/components/vcp/ArchimedesDriverPanels'
import { type ArchimedesDifficulty } from '@/components/vcp/ArchimedesLeverRow'
import { ArchimedesLeverCompareMatrix } from '@/components/vcp/ArchimedesLeverCompareMatrix'
import { ArchimedesHelpPane, ArchimedesHelpToggle } from '@/components/vcp/ArchimedesHelpPane'
import {
  ArchimedesProjectionChart,
  type ArchimedesChartMode,
} from '@/components/vcp/ArchimedesProjectionChart'
import { ArchimedesScenarioCompareTable } from '@/components/vcp/ArchimedesScenarioCompareTable'
import { ArchimedesScenarioGrid } from '@/components/vcp/ArchimedesScenarioGrid'
import { ArchimedesScenarioMetricCards } from '@/components/vcp/ArchimedesScenarioMetricCards'
import { ArchimedesTrendDialog } from '@/components/vcp/ArchimedesTrendDialog'
import { getArchimedesTrendChart, type ArchimedesTrendMetricKey } from '@/lib/vcp/archimedesTrends'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@quiver/core-ui/components/ui/toggle-group'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@quiver/core-ui/components/ui/tooltip'
import { cn } from '@quiver/core-ui/lib/utils'
import type {
  ArchimedesInputs,
  ArchimedesLeverKey,
  ArchimedesMetaResponse,
  ArchimedesPlannerSimulateResponse,
  ArchimedesPulledKey,
  ArchimedesScenarioInput,
  ArchimedesSimulateResponse,
  ArchimedesThroughputSource,
  VcpPlannerActualsResponse,
} from '@quiver/types'
import { ChevronUpIcon, PinIcon, PinOffIcon, Settings2Icon } from 'lucide-react'
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'

const DOCK_PINNED_KEY = 'archimedes-scenario-dock-pinned'

function readDockPinned(): boolean {
  if (typeof window === 'undefined') return true
  return window.localStorage.getItem(DOCK_PINNED_KEY) !== '0'
}

export type LeverEditKey = ArchimedesLeverKey | 'tpaEnabled' | 'usedHours'

const PLAN_HORIZONS = [12, 24, 36, 60] as const

export type ArchimedesWorkspaceSimData =
  | ArchimedesSimulateResponse
  | ArchimedesPlannerSimulateResponse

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
  onScheduleLever?: (key: ArchimedesLeverKey) => void
  projectionMonths: 12 | 24 | 36 | 60
  onProjectionMonthsChange: (months: 12 | 24 | 36 | 60) => void
  tornadoPct: 5 | 10 | 20
  onTornadoPctChange: (pct: 5 | 10 | 20) => void
  chartMode: ArchimedesChartMode
  onChartModeChange: (mode: ArchimedesChartMode) => void
  showDifficulty: boolean
  onShowDifficultyChange: (open: boolean) => void
  simData: ArchimedesWorkspaceSimData | undefined
  simLoading: boolean
  simFetching: boolean
  simError: Error | null
  /** Measured levers (plus usedHours) locked on Current Actuals (Planner). */
  lockedKeys?: ArchimedesPulledKey[]
  /** Org actuals for trend dialogs. Passed in calculator mode for a from-actuals unit. */
  actuals?: VcpPlannerActualsResponse | null
  /** Clinic or unit name used in trend copy when actuals are not the practice rollup. */
  trendScopeLabel?: string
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
  onScheduleLever,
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
  trendScopeLabel,
  mode = 'calculator',
  throughputSource: _throughputSource = 'hours',
}: ArchimedesWorkspaceProps) {
  const [activeTrendKey, setActiveTrendKey] = useState<ArchimedesTrendMetricKey | null>(null)
  const scenarioDockRef = useRef<HTMLDivElement>(null)
  const dockHeaderRef = useRef<HTMLDivElement>(null)
  const [scenarioDockHeight, setScenarioDockHeight] = useState(0)
  const [dockPeekHeight, setDockPeekHeight] = useState(0)
  const [scenarioDockLeft, setScenarioDockLeft] = useState(0)
  const [dockPinned, setDockPinned] = useState(readDockPinned)
  const [helpOpen, setHelpOpen] = useState(false)
  const [helpPaneWidth, setHelpPaneWidth] = useState(0)

  const isPlanner = mode === 'planner'

  const levers = meta.levers
  const diffLabels = meta.diffLabels

  const maxUtilizationInputs = useMemo((): ArchimedesInputs | null => {
    if (simData == null || !isPlanner || simData.maxUtilization == null) return null
    return {
      ...base,
      availNew: simData.maxUtilization.availNewResolved,
      tpaNew: simData.maxUtilization.tpaNewResolved,
      usedHours: simData.maxUtilization.usedHoursResolved,
    }
  }, [simData, base, isPlanner])

  const activeTrend =
    activeTrendKey != null && actuals != null
      ? getArchimedesTrendChart(activeTrendKey, actuals, {
          surface: 'calculator',
          scopeLabel: trendScopeLabel,
        })
      : null

  useEffect(() => {
    window.localStorage.setItem(DOCK_PINNED_KEY, dockPinned ? '1' : '0')
  }, [dockPinned])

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

  // Sit the dock flush against the measured help pane (the Sheet default
  // data-[side=right]:sm:max-w-sm can beat a plain sm:max-w-xl override).
  useLayoutEffect(() => {
    if (!helpOpen) {
      setHelpPaneWidth(0)
      return
    }
    const mq = window.matchMedia('(min-width: 640px)')
    let ro: ResizeObserver | null = null
    let cancelled = false
    const update = () => {
      const pane = document.querySelector<HTMLElement>('[data-archimedes-help-pane]')
      if (pane == null || !mq.matches) {
        setHelpPaneWidth(0)
        return
      }
      setHelpPaneWidth(pane.getBoundingClientRect().width)
    }
    const attach = () => {
      if (cancelled) return
      const pane = document.querySelector<HTMLElement>('[data-archimedes-help-pane]')
      if (pane == null) {
        requestAnimationFrame(attach)
        return
      }
      update()
      ro = new ResizeObserver(update)
      ro.observe(pane)
    }
    attach()
    mq.addEventListener('change', update)
    return () => {
      cancelled = true
      ro?.disconnect()
      mq.removeEventListener('change', update)
    }
  }, [helpOpen])

  useLayoutEffect(() => {
    const el = scenarioDockRef.current
    if (el == null) return
    const update = () => {
      const header = dockHeaderRef.current
      const peek = header == null ? 0 : header.offsetTop + header.offsetHeight + 8
      setScenarioDockHeight(el.getBoundingClientRect().height)
      setDockPeekHeight(peek)
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    const header = dockHeaderRef.current
    if (header != null) ro.observe(header)
    return () => ro.disconnect()
  }, [])

  const reservedDockHeight = dockPinned ? scenarioDockHeight : dockPeekHeight
  const dockHiddenOffset = Math.max(0, scenarioDockHeight - dockPeekHeight)
  const dockStyle = {
    left: scenarioDockLeft,
    right: helpPaneWidth,
    '--dock-hidden-offset': `${dockHiddenOffset}px`,
  } as CSSProperties

  const toggleHelp = () => setHelpOpen((open) => !open)

  return (
    <TooltipProvider>
      <div
        className="flex min-h-0 flex-1 flex-col gap-5"
        style={reservedDockHeight > 0 ? { paddingBottom: reservedDockHeight + 16 } : undefined}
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
        <ArchimedesHelpPane open={helpOpen} onOpenChange={setHelpOpen} actuals={actuals} />

        <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
              <ArchimedesHelpToggle pressed={helpOpen} onClick={toggleHelp} />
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
              scenarios={scenarios}
              horizonMonths={projectionMonths}
              mode={mode}
              actuals={actuals}
              onTrendOpen={setActiveTrendKey}
            />

            <ArchimedesDriverPanels
              data={simData}
              scenarios={scenarios}
              horizonMonths={projectionMonths}
              mode={mode}
              actuals={actuals}
              onTrendOpen={setActiveTrendKey}
            />

            <ArchimedesScenarioCompareTable
              data={simData}
              base={base}
              scenarios={scenarios}
              horizonMonths={projectionMonths}
              mode={mode}
            />

            {isPlanner && actuals != null ? <ArchimedesActualsPanel actuals={actuals} /> : null}

            <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
              <div className="min-w-0 xl:col-span-1">
                <ArchimedesProjectionChart
                  data={simData}
                  scenarios={scenarios}
                  chartMode={chartMode}
                  onChartModeChange={onChartModeChange}
                  mode={mode}
                />
              </div>
              <div className="min-w-0 xl:col-span-2">
                <ArchimedesLeverCompareMatrix
                  data={simData}
                  scenarios={scenarios}
                  tornadoPct={tornadoPct}
                  onTornadoPctChange={onTornadoPctChange}
                  diffLabels={diffLabels}
                  onCreateScenarioFromLever={onCreateScenarioFromLever}
                  noopLeverKeysBySource={noopLeverKeysBySource}
                  onScheduleLever={onScheduleLever}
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
              className={cn(
                'bg-background/95 border-primary group fixed bottom-0 right-0 z-40 border-t-4 px-4 pb-4 pt-3 shadow-[0_-10px_28px_rgba(0,0,0,0.16)] backdrop-blur-sm transition-[transform,right] duration-200 sm:px-6 sm:pb-6',
                !dockPinned &&
                  'translate-y-(--dock-hidden-offset) focus-within:translate-y-0 hover:translate-y-0',
              )}
              style={dockStyle}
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
                onScheduleLever={onScheduleLever}
                simFetching={simFetching}
                mode={mode}
                lockedKeys={lockedKeys}
                maxUtilizationInputs={maxUtilizationInputs}
                actuals={actuals}
                onTrendOpen={setActiveTrendKey}
                headerRef={dockHeaderRef}
                titleHelp={<ArchimedesHelpToggle pressed={helpOpen} onClick={toggleHelp} />}
                headerActions={
                  <>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-pressed={dockPinned}
                          aria-label={
                            dockPinned ? 'Auto-hide scenario inputs' : 'Pin scenario inputs'
                          }
                          onClick={() => setDockPinned((v) => !v)}
                        >
                          {dockPinned ? (
                            <PinIcon className="size-3.5" />
                          ) : (
                            <PinOffIcon className="size-3.5" />
                          )}
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="top">
                        {dockPinned
                          ? 'Auto-hide dock — show header only until hovered'
                          : 'Pin dock open'}
                      </TooltipContent>
                    </Tooltip>
                    {!dockPinned ? (
                      <ChevronUpIcon
                        className="text-muted-foreground size-4 shrink-0 transition-transform group-focus-within:rotate-180 group-hover:rotate-180"
                        aria-hidden
                      />
                    ) : null}
                  </>
                }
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
