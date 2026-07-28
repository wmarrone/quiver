import { ArchimedesActualsPanel } from '@/components/archimedes/ArchimedesActualsPanel'
import { ArchimedesCompareTable } from '@/components/archimedes/ArchimedesCompareTable'
import { ArchimedesDifficultyDialog } from '@/components/archimedes/ArchimedesDifficultyDialog'
import { ArchimedesKpiGrid } from '@/components/archimedes/ArchimedesKpiGrid'
import {
  ArchimedesLeverRow,
  type ArchimedesDifficulty,
} from '@/components/archimedes/ArchimedesLeverRow'
import { ArchimedesMethodDetails } from '@/components/archimedes/ArchimedesMethodDetails'
import {
  ArchimedesProjectionChart,
  type ArchimedesChartMode,
} from '@/components/archimedes/ArchimedesProjectionChart'
import { ArchimedesScenarioColorPicker } from '@/components/archimedes/ArchimedesScenarioColorPicker'
import { ArchimedesScenarioGrid } from '@/components/archimedes/ArchimedesScenarioGrid'
import { ArchimedesSensitivitySection } from '@/components/archimedes/ArchimedesSensitivitySection'
import { ArchimedesTrendButton } from '@/components/archimedes/ArchimedesTrendButton'
import { ArchimedesTrendDialog } from '@/components/archimedes/ArchimedesTrendDialog'
import {
  ARCHIMEDES_TREND_DEFINITIONS,
  getArchimedesTrendChart,
  isArchimedesLeverTrendKey,
  type ArchimedesTrendMetricKey,
} from '@/components/archimedes/archimedesTrends'
import {
  ActionTab,
  ActionTabAction,
  ActionTabIndicator,
  ActionTabs,
  ActionTabsList,
  ActionTabsTrailing,
} from '@quiver/core-ui/components/ui/action-tabs'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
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
import { ARCHIMEDES_LEVER_ROWS } from '@quiver/types'
import { CopyIcon, Settings2Icon, Trash2Icon, XIcon } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export type LeverEditKey = ArchimedesLeverKey | 'tpaEnabled' | 'usedHours'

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
  activeId: string
  onActiveIdChange: (id: string) => void
  onAddScenario: () => void
  onDeleteScenario: (id: string) => void
  onDuplicateScenario: (id: string) => void
  onRenameScenario: (id: string, name: string) => void
  onChangeScenarioColor: (id: string, color: string) => void
  onEditValue: (targetId: string, key: LeverEditKey, value: number | boolean) => void
  onResetScenarioVal: (id: string, key: LeverEditKey) => void
  onDeclineIsAnnualChange: (annual: boolean) => void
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
  sectionIntro?: { title: string; body: string }
  /** Lever keys locked on Current Numbers / Max Utilization (Planner). */
  lockedKeys?: ArchimedesLeverKey[]
  /** Org actuals with monthly series for trend dialogs (Planner only). */
  actuals?: VcpPlannerActualsResponse | null
  /** Planner shows Current Actuals + Max Utilization system tabs. */
  mode?: 'calculator' | 'planner'
  throughputSource?: ArchimedesThroughputSource
  /** Experimental Calculator layout: classic left panel vs bottom scenario grid. */
  layoutMode?: 'classic' | 'grid'
  onLayoutModeChange?: (mode: 'classic' | 'grid') => void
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
  activeId,
  onActiveIdChange,
  onAddScenario,
  onDeleteScenario,
  onDuplicateScenario,
  onRenameScenario,
  onChangeScenarioColor,
  onEditValue,
  onResetScenarioVal,
  onDeclineIsAnnualChange,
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
  sectionIntro = {
    title: 'Your clinic & scenarios',
    body: "Start on Baseline and enter your clinic's data. Add tabs to test changes — each scenario inherits the baseline; adjust only what you want.",
  },
  lockedKeys,
  actuals = null,
  mode = 'calculator',
  throughputSource = 'hours',
  layoutMode = 'classic',
  onLayoutModeChange,
}: ArchimedesWorkspaceProps) {
  const [activeTrendKey, setActiveTrendKey] = useState<ArchimedesTrendMetricKey | null>(null)
  const scenarioDockRef = useRef<HTMLDivElement>(null)
  const [scenarioDockHeight, setScenarioDockHeight] = useState(0)
  const [scenarioDockLeft, setScenarioDockLeft] = useState(0)

  const isPlanner = mode === 'planner'
  const isGridLayout = layoutMode === 'grid' && !isPlanner
  const isActualsTab = activeId === 'actuals'
  const isMaxTab = activeId === 'max'
  const isBaseTab = activeId === 'base'
  const isSystemSimTab = isMaxTab || isActualsTab
  const activeScn =
    isActualsTab || isMaxTab || isBaseTab
      ? null
      : (scenarios.find((s) => s.id === activeId) ?? null)

  const baselineName = isPlanner ? 'Current Numbers' : 'Baseline'
  const activeName = isActualsTab
    ? 'Current Actuals'
    : isMaxTab
      ? 'Max Utilization'
      : (activeScn?.name ?? baselineName)

  const activeInputs: ArchimedesInputs = isMaxTab
    ? { ...base, usedHours: Math.max(0, base.availableHours) }
    : activeScn == null
      ? base
      : ({ ...base, ...activeScn.vals } as ArchimedesInputs)

  const lockedKeySet = lockedKeys != null ? new Set(lockedKeys) : null
  // Planner Current Actuals / Max Utilization (and legacy base) render read-only
  // lever cards; Current Actuals shows measured values that cannot be edited.
  const baseLockingActive = (isBaseTab || isMaxTab || isActualsTab) && lockedKeySet != null
  const allLeversReadOnly = isMaxTab || isActualsTab
  const isLeverLocked = (key: ArchimedesLeverKey) =>
    allLeversReadOnly ||
    ((isBaseTab || isMaxTab || isActualsTab) && lockedKeySet != null && lockedKeySet.has(key))
  /** On Current Actuals, only show numbers for levers hydrated from org actuals. */
  const isMeasured = (key: ArchimedesLeverKey) =>
    !isActualsTab || (lockedKeySet != null && lockedKeySet.has(key))
  const usedHoursMeasured = !isActualsTab || actuals?.usedProviderHoursActual != null

  const levers = meta.levers
  const groups = meta.groups
  const diffLabels = meta.diffLabels
  const timeExistingMeta = levers.find((l) => l.key === 'timeOnExisting')
  const lowExisting =
    isMeasured('timeOnExisting') &&
    timeExistingMeta?.minExpected != null &&
    activeInputs.timeOnExisting < timeExistingMeta.minExpected

  const privT = activeInputs.timeNewHelped
  const miniVal = Math.max(0, Math.round((0.4 * privT) / 5) * 5)
  const sameCare = activeInputs.tpaTimeHelped === privT
  const minimized = activeInputs.tpaTimeHelped === miniVal && !sameCare

  const activeSim = isMaxTab
    ? simData?.maxUtilization
    : isBaseTab || isActualsTab
      ? simData?.base
      : (simData?.scenarios.find((s) => s.id === activeId)?.sim ?? simData?.base)

  // Demand levers are people counts (may be fractional monthly averages); TPA share %
  // is calculated below from those counts, never stored/edited as a percentage.
  // Everywhere except Max Utilization we show the *entered* demand — the opportunities
  // the user typed — not the capacity-resolved value. If capacity can't serve them all,
  // the excess surfaces as "New opps wasted / mo", it does not shrink the entered number.
  // Max Utilization is intentionally hours-driven: it answers "what demand exactly fills
  // the available hours", so it shows the throughput-resolved value.
  const displayAvailNew = isMaxTab
    ? (activeSim?.availNewResolved ?? activeInputs.availNew)
    : activeInputs.availNew
  const displayTpaNew = isMaxTab
    ? (activeSim?.tpaNewResolved ?? activeInputs.tpaNew)
    : activeInputs.tpaNew
  const availNewMeasured = isMeasured('availNew')
  const tpaNewMeasured = isMeasured('tpaNew')
  const tpaShareMeasured = availNewMeasured && tpaNewMeasured
  const totNew = (displayAvailNew || 0) + (displayTpaNew || 0)
  const tpaSharePct = totNew > 0 ? Math.round((100 * (displayTpaNew || 0)) / totNew) : 0
  const tpaEnabledChanged = activeScn != null && 'tpaEnabled' in activeScn.vals

  const usedHoursValue = Math.min(
    Math.max(0, activeInputs.usedHours || 0),
    Math.max(0, activeInputs.availableHours || 0),
  )
  const availableHoursMeasured = isMeasured('availableHours')
  const utilMeasured = usedHoursMeasured && availableHoursMeasured
  const utilPct =
    activeInputs.availableHours > 0
      ? Math.round((100 * usedHoursValue) / activeInputs.availableHours)
      : 0
  const usedHoursChanged = activeScn != null && 'usedHours' in activeScn.vals
  const hoursDerivedNote = isActualsTab
    ? null
    : throughputSource === 'hours'
      ? 'Patient volume is calculated from provider hours used + mix.'
      : 'Provider hours used updates from the simulated utilization of your demand inputs.'

  const declineRateLocked = isLeverLocked('declineRate')
  const declineUnit = declineRateLocked ? (
    <span>% per {base.declineIsAnnual ? 'year' : 'month'}</span>
  ) : (
    <span className="inline-flex items-center gap-1">
      % per
      <Select
        value={base.declineIsAnnual ? 'year' : 'month'}
        onValueChange={(v) => onDeclineIsAnnualChange(v === 'year')}
      >
        <SelectTrigger size="sm" className="h-6 w-[4.75rem] text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="year">year</SelectItem>
          <SelectItem value="month">month</SelectItem>
        </SelectContent>
      </Select>
    </span>
  )

  const activeTrend =
    activeTrendKey != null && actuals != null
      ? getArchimedesTrendChart(activeTrendKey, actuals)
      : null

  const revenueTrendDef = ARCHIMEDES_TREND_DEFINITIONS.revenue
  const showRevenueTrend = actuals != null && revenueTrendDef.hasSeries(actuals)

  const showSimulationChrome = !isActualsTab

  const tpaOn = activeInputs.tpaEnabled !== false
  const hideTpaToggle = baseLockingActive || isSystemSimTab
  const leverByKey = Object.fromEntries(levers.map((l) => [l.key, l])) as Record<
    ArchimedesLeverKey,
    (typeof levers)[number]
  >

  const renderLeverControl = (key: ArchimedesLeverKey) => {
    const m = leverByKey[key]
    if (m == null) return null
    const changed = activeScn != null && m.key in activeScn.vals
    const readOnly = isLeverLocked(m.key)
    const trendKey = isArchimedesLeverTrendKey(m.key) ? m.key : null
    const trendDef = trendKey != null ? ARCHIMEDES_TREND_DEFINITIONS[trendKey] : null
    const showTrend =
      trendKey != null && trendDef != null && actuals != null && trendDef.hasSeries(actuals)
    const isDemandLever = m.key === 'availNew' || m.key === 'tpaNew'
    const demandValue =
      m.key === 'availNew'
        ? displayAvailNew
        : m.key === 'tpaNew'
          ? displayTpaNew
          : activeInputs[m.key]
    return (
      <ArchimedesLeverRow
        key={m.key}
        label={m.label}
        value={isDemandLever ? demandValue : activeInputs[m.key]}
        onValueChange={(v) => onEditValue(activeId, m.key, v)}
        min={m.min}
        max={m.max}
        step={m.step}
        difficulty={difficulty[m.key]}
        diffLabels={diffLabels}
        unit={m.key === 'declineRate' ? declineUnit : m.unit}
        help={
          isDemandLever && !isActualsTab && throughputSource === 'hours'
            ? `${m.help} When provider hours used is the driver, this value is calculated from hours + mix.`
            : m.help
        }
        changed={changed}
        accentColor={changed ? (activeScn?.color ?? undefined) : undefined}
        readOnly={readOnly}
        valueUnavailable={!isMeasured(m.key)}
        onReset={changed ? () => onResetScenarioVal(activeId, m.key) : undefined}
        action={
          showTrend && trendKey != null ? (
            <ArchimedesTrendButton
              onClick={() => setActiveTrendKey(trendKey)}
              ariaLabel={trendDef.ariaLabel}
            />
          ) : undefined
        }
      />
    )
  }

  // Float the scenario dock above the window bottom, inset by the left nav rail width.
  useEffect(() => {
    if (!isGridLayout) {
      setScenarioDockLeft(0)
      return
    }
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
  }, [isGridLayout])

  useLayoutEffect(() => {
    if (!isGridLayout) {
      setScenarioDockHeight(0)
      return
    }
    const el = scenarioDockRef.current
    if (el == null) return
    const update = () => setScenarioDockHeight(el.getBoundingClientRect().height)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [isGridLayout])

  return (
    <TooltipProvider>
      <div
        className="flex min-h-0 flex-1 flex-col gap-5"
        style={
          isGridLayout && scenarioDockHeight > 0
            ? { paddingBottom: scenarioDockHeight + 16 }
            : undefined
        }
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
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            <p className="text-muted-foreground mt-1 max-w-2xl text-sm">{description}</p>
            {subtitle != null ? (
              <p className="text-muted-foreground mt-1 text-xs">{subtitle}</p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {headerExtra}
            {onLayoutModeChange != null && !isPlanner ? (
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                value={layoutMode}
                onValueChange={(v) => {
                  if (v === 'classic' || v === 'grid') onLayoutModeChange(v)
                }}
                aria-label="Workspace layout"
              >
                <ToggleGroupItem value="classic">Classic</ToggleGroupItem>
                <ToggleGroupItem value="grid">Compare grid</ToggleGroupItem>
              </ToggleGroup>
            ) : null}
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

        <div className="flex items-start gap-3">
          <div className="bg-primary text-primary-foreground flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold">
            1
          </div>
          <div>
            <h2 className="text-lg font-semibold">{sectionIntro.title}</h2>
            <p className="text-muted-foreground text-sm">{sectionIntro.body}</p>
          </div>
        </div>

        {!isGridLayout ? (
          <ActionTabs value={activeId} onValueChange={onActiveIdChange}>
            <ActionTabsList>
              {isPlanner ? (
                <>
                  <ActionTab value="actuals">
                    <ActionTabIndicator className="bg-foreground" />
                    Current Actuals
                  </ActionTab>
                  <ActionTab value="max">
                    <ActionTabIndicator className="bg-forest-600" />
                    Max Utilization
                  </ActionTab>
                </>
              ) : (
                <ActionTab value="base">
                  <ActionTabIndicator className="bg-foreground" />
                  {baselineName}
                </ActionTab>
              )}
              {scenarios.map((s) => (
                <ActionTab key={s.id} value={s.id}>
                  <ActionTabIndicator style={{ backgroundColor: s.color }} />
                  {s.name}
                  <ActionTabAction
                    title="Remove scenario"
                    aria-label={`Remove ${s.name}`}
                    onClick={() => onDeleteScenario(s.id)}
                  >
                    <XIcon className="size-3" />
                  </ActionTabAction>
                </ActionTab>
              ))}
              <ActionTabsTrailing>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="border-dashed"
                  onClick={onAddScenario}
                >
                  + Add scenario
                </Button>
                {simFetching ? <Spinner className="text-muted-foreground size-4" /> : null}
              </ActionTabsTrailing>
            </ActionTabsList>
          </ActionTabs>
        ) : null}

        {isGridLayout ? (
          <div className="flex flex-col gap-3.5">
            {simData != null ? (
              <>
                <ArchimedesProjectionChart
                  data={simData}
                  horizon={projectionMonths}
                  onHorizonChange={onProjectionMonthsChange}
                  chartMode={chartMode}
                  onChartModeChange={onChartModeChange}
                  activeId={activeId}
                  mode={mode}
                />
                {activeSim != null ? (
                  <ArchimedesKpiGrid
                    sim={activeSim}
                    inputs={activeInputs}
                    horizon={projectionMonths}
                    activeName={activeName}
                  />
                ) : null}
              </>
            ) : simLoading ? (
              <div className="flex items-center justify-center gap-2 py-20">
                <Spinner className="size-5" />
                <span className="text-muted-foreground text-sm">Running simulation…</span>
              </div>
            ) : null}
          </div>
        ) : isActualsTab && actuals == null ? (
          <div className="flex items-center justify-center gap-2 py-20">
            <Spinner className="size-5" />
            <span className="text-muted-foreground text-sm">Loading actuals…</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <Card>
              <CardHeader>
                {isActualsTab ? (
                  <>
                    <CardTitle className="flex items-center gap-2">
                      Current actuals
                      <Badge variant="secondary">measured</Badge>
                    </CardTitle>
                    <CardDescription className="col-span-full">
                      Your clinic as measured over the selected T3/T12 window. Read-only — add a
                      scenario to model changes.
                    </CardDescription>
                  </>
                ) : isBaseTab ? (
                  <>
                    <CardTitle className="flex items-center gap-2">
                      {baselineName}
                      <Badge variant="secondary">live</Badge>
                    </CardTitle>
                    <CardDescription className="col-span-full">
                      Your starting numbers. Type a value — results update after a short pause. Add
                      a scenario to test changes against this baseline. Badges show difficulty.
                    </CardDescription>
                  </>
                ) : isMaxTab ? (
                  <>
                    <CardTitle className="flex items-center gap-2">
                      Max utilization
                      <Badge variant="secondary">read-only</Badge>
                    </CardTitle>
                    <CardDescription className="col-span-full">
                      Same ratios as current actuals, with provider hours used set to all available
                      hours. Volume scales up freely to fill capacity. Add a scenario to change
                      levers.
                    </CardDescription>
                  </>
                ) : activeScn != null ? (
                  <>
                    <div className="flex items-center gap-2">
                      <ArchimedesScenarioColorPicker
                        color={activeScn.color}
                        label={activeScn.name}
                        onColorChange={(color) => onChangeScenarioColor(activeScn.id, color)}
                      />
                      <Input
                        className="h-8 flex-1 font-semibold"
                        value={activeScn.name}
                        onChange={(e) => onRenameScenario(activeScn.id, e.target.value)}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        onClick={() => onDuplicateScenario(activeScn.id)}
                        aria-label={`Duplicate ${activeScn.name}`}
                        title="Duplicate scenario"
                      >
                        <CopyIcon className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        className="text-destructive"
                        onClick={() => onDeleteScenario(activeScn.id)}
                        aria-label={`Remove ${activeScn.name}`}
                        title="Remove scenario"
                      >
                        <Trash2Icon className="size-3.5" />
                      </Button>
                    </div>
                    <CardDescription className="col-span-full">
                      Adjust only what you want to test — unchanged levers follow current numbers.
                      Changed levers are highlighted; click reset to revert one.
                    </CardDescription>
                  </>
                ) : null}
                {!hideTpaToggle ? (
                  <CardAction className="row-span-1 self-center">
                    <Label className="text-foreground text-xs font-medium normal-case tracking-normal">
                      <Checkbox
                        checked={tpaOn}
                        onCheckedChange={(checked) =>
                          onEditValue(activeId, 'tpaEnabled', checked === true)
                        }
                      />
                      See TPA patients
                      {tpaEnabledChanged ? (
                        <span className="text-primary font-bold"> · differs from Current</span>
                      ) : null}
                    </Label>
                  </CardAction>
                ) : null}
              </CardHeader>
              <CardContent className="flex flex-col gap-1">
                {hideTpaToggle && !tpaOn ? (
                  <p className="text-muted-foreground mb-2 text-xs">
                    No TPA patient data for this window — modeled as private-pay only.
                  </p>
                ) : null}
                {groups.map((g) => {
                  const isCapacity = g === 'Capacity'
                  const isDemand = g === 'Demand'
                  const isEfficiency = g === 'Efficiency'
                  const rows = ARCHIMEDES_LEVER_ROWS[g] ?? []
                  const hasTpaColumn = tpaOn && rows.some((r) => r.tpaKey != null)

                  return (
                    <div key={g} className="mt-2 first:mt-0">
                      <div className="text-muted-foreground border-border mb-1 flex items-center border-b pb-1 text-[11px] font-semibold uppercase tracking-wide">
                        <span>{g}</span>
                      </div>

                      {isCapacity ? (
                        <>
                          <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
                            <div className="min-w-0">{renderLeverControl('availableHours')}</div>
                            <div className="min-w-0">
                              <ArchimedesLeverRow
                                label="Provider hours used"
                                value={usedHoursValue}
                                onValueChange={(v) => onEditValue(activeId, 'usedHours', v)}
                                min={0}
                                max={Math.max(0, activeInputs.availableHours || 0)}
                                step={1}
                                difficulty={4}
                                diffLabels={diffLabels}
                                unit="hrs / month"
                                help="Provider hours currently used for patient care each month. Raising this scales patient volume at your current private:TPA mix to fill those hours — useful for modeling what happens when empty slots are filled."
                                changed={usedHoursChanged}
                                accentColor={
                                  usedHoursChanged ? (activeScn?.color ?? undefined) : undefined
                                }
                                readOnly={allLeversReadOnly}
                                valueUnavailable={!usedHoursMeasured}
                                onReset={
                                  usedHoursChanged
                                    ? () => onResetScenarioVal(activeId, 'usedHours')
                                    : undefined
                                }
                              />
                            </div>
                          </div>
                          {hoursDerivedNote != null ? (
                            <p className="text-muted-foreground mt-1 text-xs">{hoursDerivedNote}</p>
                          ) : null}
                          <div className="bg-muted/50 border-border mt-1.5 rounded-lg border px-2.5 py-1.5 text-xs">
                            Utilization:{' '}
                            <span className="text-foreground font-semibold">
                              {utilMeasured ? `${utilPct}%` : '—'}
                            </span>{' '}
                            — {usedHoursMeasured ? Math.round(usedHoursValue) : '—'} of{' '}
                            {availableHoursMeasured
                              ? Math.round(activeInputs.availableHours || 0)
                              : '—'}{' '}
                            hrs / month <span className="text-muted-foreground">(calculated)</span>
                          </div>
                        </>
                      ) : null}

                      {hasTpaColumn ? (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div className="border-border flex min-w-0 flex-col gap-0.5 rounded-lg border p-2.5">
                            <div className="text-muted-foreground mb-1 text-[10px] font-semibold uppercase tracking-wide">
                              Private pay
                            </div>
                            {rows.map((row) =>
                              row.privateKey != null ? (
                                <div key={row.privateKey}>{renderLeverControl(row.privateKey)}</div>
                              ) : null,
                            )}
                          </div>
                          <div className="border-border bg-primary/5 flex min-w-0 flex-col gap-0.5 rounded-lg border p-2.5">
                            <div className="text-muted-foreground mb-1 text-[10px] font-semibold uppercase tracking-wide">
                              TPA
                            </div>
                            {rows.map((row) => {
                              if (row.tpaKey == null) return null
                              const isHelpedTimeRow = isEfficiency && row.tpaKey === 'tpaTimeHelped'
                              return (
                                <div key={row.tpaKey}>
                                  {renderLeverControl(row.tpaKey)}
                                  {isHelpedTimeRow && !isActualsTab ? (
                                    <div className="flex flex-wrap items-center gap-2 py-1.5">
                                      <span className="text-xs font-medium">TPA service model</span>
                                      <ToggleGroup
                                        type="single"
                                        variant="outline"
                                        size="sm"
                                        value={sameCare ? 'same' : minimized ? 'min' : ''}
                                        onValueChange={(v) => {
                                          if (allLeversReadOnly) return
                                          if (v === 'same')
                                            onEditValue(activeId, 'tpaTimeHelped', privT)
                                          if (v === 'min')
                                            onEditValue(activeId, 'tpaTimeHelped', miniVal)
                                        }}
                                      >
                                        <ToggleGroupItem value="same" disabled={allLeversReadOnly}>
                                          Same as private
                                        </ToggleGroupItem>
                                        <ToggleGroupItem value="min" disabled={allLeversReadOnly}>
                                          Minimized
                                        </ToggleGroupItem>
                                      </ToggleGroup>
                                      <span className="text-muted-foreground text-xs">
                                        {sameCare
                                          ? 'full care'
                                          : minimized
                                            ? 'reduced service'
                                            : 'custom'}
                                      </span>
                                    </div>
                                  ) : null}
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      ) : (
                        rows.map((row) => {
                          const showPrivate = row.privateKey != null
                          if (!showPrivate) return null
                          const rowKey = `${row.privateKey ?? ''}-${row.tpaKey ?? ''}`
                          return (
                            <div key={rowKey}>
                              {row.privateKey != null ? renderLeverControl(row.privateKey) : null}
                            </div>
                          )
                        })
                      )}

                      {isDemand && tpaOn ? (
                        <div className="bg-muted/50 border-border mt-1.5 rounded-lg border px-2.5 py-1.5 text-xs">
                          TPA share of new patients:{' '}
                          <span className="text-foreground font-semibold">
                            {tpaShareMeasured ? `${tpaSharePct}%` : '—'}
                          </span>{' '}
                          —{' '}
                          {tpaNewMeasured
                            ? (Math.round((displayTpaNew || 0) * 10) / 10).toLocaleString()
                            : '—'}{' '}
                          TPA of{' '}
                          {tpaShareMeasured ? (Math.round(totNew * 10) / 10).toLocaleString() : '—'}{' '}
                          new patients / month{' '}
                          <span className="text-muted-foreground">(calculated)</span>
                        </div>
                      ) : null}
                    </div>
                  )
                })}
                {lowExisting ? (
                  <Alert className="mt-3">
                    <AlertTitle>Low existing-patient time</AlertTitle>
                    <AlertDescription>
                      Time per existing patient ({activeInputs.timeOnExisting} min/yr) is below the
                      recommended minimum of {timeExistingMeta?.minExpected} min/yr. Allowed, but
                      under-serving existing patients tends to raise decline over time.
                    </AlertDescription>
                  </Alert>
                ) : null}
              </CardContent>
            </Card>

            <div className="flex flex-col gap-3.5">
              {isActualsTab ? (
                actuals != null ? (
                  <ArchimedesActualsPanel
                    actuals={actuals}
                    revenueTrendButton={
                      showRevenueTrend ? (
                        <ArchimedesTrendButton
                          onClick={() => setActiveTrendKey('revenue')}
                          ariaLabel={revenueTrendDef.ariaLabel}
                        />
                      ) : undefined
                    }
                  />
                ) : null
              ) : simData != null ? (
                <>
                  <ArchimedesProjectionChart
                    data={simData}
                    horizon={projectionMonths}
                    onHorizonChange={onProjectionMonthsChange}
                    chartMode={chartMode}
                    onChartModeChange={onChartModeChange}
                    activeId={isMaxTab ? 'max' : activeId}
                    mode={mode}
                  />
                  {activeSim != null ? (
                    <ArchimedesKpiGrid
                      sim={activeSim}
                      inputs={activeInputs}
                      horizon={projectionMonths}
                      activeName={activeName}
                      revenueTrendButton={
                        showRevenueTrend ? (
                          <ArchimedesTrendButton
                            onClick={() => setActiveTrendKey('revenue')}
                            ariaLabel={revenueTrendDef.ariaLabel}
                          />
                        ) : undefined
                      }
                    />
                  ) : null}
                </>
              ) : simLoading ? (
                <div className="flex items-center justify-center gap-2 py-20">
                  <Spinner className="size-5" />
                  <span className="text-muted-foreground text-sm">Running simulation…</span>
                </div>
              ) : null}
            </div>
          </div>
        )}

        {showSimulationChrome && simData != null ? (
          <ArchimedesCompareTable
            data={simData}
            horizon={projectionMonths}
            activeId={isMaxTab ? 'max' : activeId}
            mode={mode}
          />
        ) : null}

        {showSimulationChrome && simData?.sensitivity != null ? (
          <ArchimedesSensitivitySection
            raw={simData.sensitivity.raw}
            adjusted={simData.sensitivity.adjusted}
            tornadoPct={tornadoPct}
            onTornadoPctChange={onTornadoPctChange}
            horizon={projectionMonths}
            activeName={activeName}
            diffLabels={diffLabels}
          />
        ) : null}

        <ArchimedesMethodDetails />

        {isGridLayout
          ? createPortal(
              <TooltipProvider>
                <div
                  ref={scenarioDockRef}
                  className="bg-background/95 border-border fixed bottom-0 right-0 z-40 border-t px-4 pb-4 pt-3 shadow-[0_-8px_24px_rgba(0,0,0,0.12)] backdrop-blur-sm sm:px-6 sm:pb-6"
                  style={{ left: scenarioDockLeft }}
                >
                  <ArchimedesScenarioGrid
                    base={base}
                    scenarios={scenarios}
                    activeId={activeId}
                    onActiveIdChange={onActiveIdChange}
                    onAddScenario={onAddScenario}
                    onDeleteScenario={onDeleteScenario}
                    onDuplicateScenario={onDuplicateScenario}
                    onRenameScenario={onRenameScenario}
                    onChangeScenarioColor={onChangeScenarioColor}
                    onEditValue={onEditValue}
                    onResetScenarioVal={onResetScenarioVal}
                    simFetching={simFetching}
                  />
                </div>
              </TooltipProvider>,
              document.body,
            )
          : null}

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
