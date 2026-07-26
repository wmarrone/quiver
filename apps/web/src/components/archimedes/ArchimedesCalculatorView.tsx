import { ARCHIMEDES_SCENARIO_COLORS } from '@/components/archimedes/archimedesScenarioColors'
import { ArchimedesWorkspace, type LeverEditKey } from '@/components/archimedes/ArchimedesWorkspace'
import type { ArchimedesChartMode } from '@/components/archimedes/ArchimedesProjectionChart'
import type { ArchimedesDifficulty } from '@/components/archimedes/ArchimedesLeverRow'
import { useArchimedesMetaQuery } from '@/hooks/useArchimedesMeta'
import { useArchimedesSimulate } from '@/hooks/useArchimedesSimulate'
import { useVcpPlanDetailQuery, useVcpPlanMutations } from '@/hooks/useVcpPlans'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import {
  normalizeVcpPlanActiveScenarioId,
  type ArchimedesInputs,
  type ArchimedesLeverKey,
  type ArchimedesScenarioInput,
  type ArchimedesSimulateRequest,
  type ArchimedesThroughputSource,
  type VcpPlanUnitModel,
} from '@quiver/types'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

export function ArchimedesCalculatorView() {
  const metaQuery = useArchimedesMetaQuery()
  const meta = metaQuery.data
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()

  const planSlugParam = searchParams.get('planSlug') ?? undefined
  const unitSlugParam = searchParams.get('unitSlug') ?? undefined
  const planDetailQuery = useVcpPlanDetailQuery(planSlugParam)
  const planMutations = useVcpPlanMutations(planSlugParam)
  const createMutations = useVcpPlanMutations()

  const [base, setBase] = useState<ArchimedesInputs | null>(null)
  const [difficulty, setDifficulty] = useState<Record<
    ArchimedesLeverKey,
    ArchimedesDifficulty
  > | null>(null)
  const [scenarios, setScenarios] = useState<ArchimedesScenarioInput[]>([])
  const [activeId, setActiveId] = useState<string>('base')
  const [projectionMonths, setProjectionMonths] = useState<12 | 24 | 36 | 60>(36)
  const [tornadoPct, setTornadoPct] = useState<5 | 10 | 20>(10)
  const [chartMode, setChartMode] = useState<ArchimedesChartMode>('cumRev')
  const [showDifficulty, setShowDifficulty] = useState(false)
  const [throughputSource, setThroughputSource] = useState<ArchimedesThroughputSource>('hours')
  const [savePlanName, setSavePlanName] = useState('')
  const [saveUnitLabel, setSaveUnitLabel] = useState('Primary site')
  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const writingBack = useRef(false)
  const hydratedUnitKey = useRef<string | null>(null)

  useEffect(() => {
    if (meta == null || base != null) return
    // Calculator-specific starting values (Planner hydrates these from actuals).
    setBase({ ...meta.defaults, timeNewHelped: 120, tpaTimeHelped: 90, atp: 3650 })
    setDifficulty({ ...meta.defaultDifficulty })
  }, [meta, base])

  // Load unit model from plan when deep-linked.
  useEffect(() => {
    if (planSlugParam == null || unitSlugParam == null) return
    if (planDetailQuery.data == null || meta == null) return
    const key = `${planSlugParam}:${unitSlugParam}`
    if (hydratedUnitKey.current === key) return
    const unit = planDetailQuery.data.units.find((u) => u.slug === unitSlugParam)
    if (unit == null) return
    const model = unit.model
    setBase({ ...model.base })
    setScenarios(model.scenarios ?? [])
    setActiveId(normalizeVcpPlanActiveScenarioId(model.activeScenarioId) ?? 'base')
    if (model.difficulty != null) {
      setDifficulty({ ...meta.defaultDifficulty, ...model.difficulty })
    }
    if (model.tornadoPct != null) setTornadoPct(model.tornadoPct)
    if (model.throughputSource != null) setThroughputSource(model.throughputSource)
    setSaveUnitLabel(unit.label)
    hydratedUnitKey.current = key
  }, [planSlugParam, unitSlugParam, planDetailQuery.data, meta])

  const simulateRequest = useMemo((): ArchimedesSimulateRequest | null => {
    if (base == null || difficulty == null) return null
    return {
      base,
      scenarios,
      horizon: projectionMonths,
      tornadoPct,
      difficulty,
      activeId,
      includeSensitivity: true,
      throughputSource,
    }
  }, [base, scenarios, projectionMonths, tornadoPct, difficulty, activeId, throughputSource])

  const simQuery = useArchimedesSimulate(simulateRequest)

  const setLever = useCallback((key: keyof ArchimedesInputs, value: number | boolean) => {
    setBase((b) => (b == null ? b : { ...b, [key]: value }))
  }, [])

  const updScenarioVal = useCallback(
    (id: string, key: LeverEditKey, value: number | boolean | '') => {
      if (base == null) return
      setScenarios((list) =>
        list.map((s) => {
          if (s.id !== id) return s
          const vals = { ...s.vals }
          if (
            value === '' ||
            value === null ||
            (typeof value === 'number' && Number.isNaN(value))
          ) {
            delete vals[key]
          } else {
            const baseVal = base[key as keyof ArchimedesInputs]
            if (value === baseVal) delete vals[key]
            else vals[key] = value
          }
          return { ...s, vals }
        }),
      )
    },
    [base],
  )

  const editValue = useCallback(
    (key: LeverEditKey, value: number | boolean) => {
      if (key === 'usedHours') setThroughputSource('hours')
      if (key === 'availNew' || key === 'tpaNew') setThroughputSource('demand')
      if (activeId === 'base') {
        setLever(key, value)
      } else {
        updScenarioVal(activeId, key, value)
      }
    },
    [activeId, setLever, updScenarioVal],
  )

  // Two-way hours↔demand link via server echo.
  useEffect(() => {
    const data = simQuery.data
    if (data == null || base == null || writingBack.current) return

    const sim =
      activeId === 'base'
        ? data.base
        : (data.scenarios.find((s) => s.id === activeId)?.sim ?? data.base)

    writingBack.current = true
    try {
      if (throughputSource === 'hours') {
        const nextPriv = Math.round(sim.availNewResolved * 10) / 10
        const nextTpa = Math.round(sim.tpaNewResolved * 10) / 10
        if (activeId === 'base') {
          if (Math.abs(base.availNew - nextPriv) > 0.05 || Math.abs(base.tpaNew - nextTpa) > 0.05) {
            setBase((b) => (b == null ? b : { ...b, availNew: nextPriv, tpaNew: nextTpa }))
          }
        } else {
          const scn = scenarios.find((s) => s.id === activeId)
          if (scn == null) return
          const curPriv = (scn.vals.availNew as number | undefined) ?? base.availNew
          const curTpa = (scn.vals.tpaNew as number | undefined) ?? base.tpaNew
          if (Math.abs(curPriv - nextPriv) > 0.05) updScenarioVal(activeId, 'availNew', nextPriv)
          if (Math.abs(curTpa - nextTpa) > 0.05) updScenarioVal(activeId, 'tpaNew', nextTpa)
        }
      } else {
        const nextUsed = Math.round(sim.usedHoursResolved * 10) / 10
        if (activeId === 'base') {
          if (Math.abs(base.usedHours - nextUsed) > 0.05) {
            setLever('usedHours', nextUsed)
          }
        } else {
          const scn = scenarios.find((s) => s.id === activeId)
          if (scn == null) return
          const curUsed = (scn.vals.usedHours as number | undefined) ?? base.usedHours
          if (Math.abs(curUsed - nextUsed) > 0.05) updScenarioVal(activeId, 'usedHours', nextUsed)
        }
      }
    } finally {
      // Allow the next response to write back after React applies state.
      queueMicrotask(() => {
        writingBack.current = false
      })
    }
  }, [simQuery.data, throughputSource, activeId, base, scenarios, setLever, updScenarioVal])

  const addScenario = useCallback(() => {
    const id = `scn-${Date.now()}`
    const color = ARCHIMEDES_SCENARIO_COLORS[scenarios.length % ARCHIMEDES_SCENARIO_COLORS.length]!
    setScenarios((s) => [...s, { id, name: `Scenario ${s.length + 1}`, color, vals: {} }])
    setActiveId(id)
    setThroughputSource('hours')
  }, [scenarios.length])

  const delScenario = useCallback(
    (id: string) => {
      setScenarios((l) => l.filter((s) => s.id !== id))
      if (activeId === id) setActiveId('base')
    },
    [activeId],
  )

  const renameScenario = useCallback((id: string, name: string) => {
    setScenarios((l) => l.map((s) => (s.id === id ? { ...s, name } : s)))
  }, [])

  const buildUnitModel = useCallback((): VcpPlanUnitModel | null => {
    if (base == null || difficulty == null) return null
    return {
      base,
      scenarios,
      activeScenarioId: normalizeVcpPlanActiveScenarioId(activeId),
      difficulty,
      tornadoPct,
      throughputSource,
    }
  }, [base, difficulty, scenarios, activeId, tornadoPct, throughputSource])

  const onSaveAsPlan = async () => {
    const model = buildUnitModel()
    const name = savePlanName.trim()
    if (model == null || name.length === 0) return
    setSaveError(null)
    setSaveMessage(null)
    try {
      const detail = await createMutations.createPlan.mutateAsync({
        name,
        kind: 'calculator',
        projectionMonths,
        defaultModel: model,
        initialUnit: {
          label: saveUnitLabel.trim() || 'Primary site',
          model,
        },
      })
      setSaveMessage(`Saved plan “${detail.name}”.`)
      void navigate(`/vcp/plans/${detail.slug}`)
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save plan')
    }
  }

  const onSaveToUnit = async () => {
    if (planSlugParam == null || unitSlugParam == null) return
    const model = buildUnitModel()
    if (model == null) return
    setSaveError(null)
    setSaveMessage(null)
    try {
      await planMutations.patchUnit.mutateAsync({
        unitSlug: unitSlugParam,
        body: {
          label: saveUnitLabel.trim() || undefined,
          model,
        },
      })
      setSaveMessage('Saved model to plan unit.')
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to update plan unit')
    }
  }

  if (metaQuery.isLoading || (meta != null && base == null)) {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 py-16">
        <Spinner className="size-5" />
        <span className="text-muted-foreground text-sm">Loading calculator…</span>
      </div>
    )
  }

  if (metaQuery.isError || meta == null || base == null || difficulty == null) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load calculator</AlertTitle>
        <AlertDescription>
          {metaQuery.error instanceof Error
            ? metaQuery.error.message
            : 'Failed to load Archimedes metadata.'}
        </AlertDescription>
      </Alert>
    )
  }

  const editingExisting = planSlugParam != null && unitSlugParam != null
  const savePending = createMutations.createPlan.isPending || planMutations.patchUnit.isPending

  return (
    <ArchimedesWorkspace
      title="VCP Calculator"
      description="Model clinic revenue and find the levers that move it most. Use provider hours used to see what happens when empty schedule slots are filled — capacity is the hidden constraint."
      headerExtra={
        <div className="flex flex-col items-stretch gap-2 sm:items-end">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="outline" size="sm" asChild>
              <Link to="/vcp/plans">Plans</Link>
            </Button>
            {editingExisting ? (
              <Button
                type="button"
                size="sm"
                disabled={savePending}
                onClick={() => void onSaveToUnit()}
              >
                {savePending ? <Spinner className="size-4" /> : 'Save to plan unit'}
              </Button>
            ) : null}
          </div>
          {!editingExisting ? (
            <div className="border-border bg-muted/40 flex w-full max-w-md flex-col gap-2 rounded-lg border p-2.5 sm:w-[22rem]">
              <div className="text-xs font-semibold">Save as plan</div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="save-plan-name" className="text-xs">
                  Plan name
                </Label>
                <Input
                  id="save-plan-name"
                  className="h-8"
                  value={savePlanName}
                  onChange={(e) => setSavePlanName(e.target.value)}
                  placeholder="FY27 model"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="save-unit-label" className="text-xs">
                  Site label
                </Label>
                <Input
                  id="save-unit-label"
                  className="h-8"
                  value={saveUnitLabel}
                  onChange={(e) => setSaveUnitLabel(e.target.value)}
                  placeholder="Primary site"
                />
              </div>
              <Button
                type="button"
                size="sm"
                disabled={savePlanName.trim().length === 0 || savePending}
                onClick={() => void onSaveAsPlan()}
              >
                {savePending ? <Spinner className="size-4" /> : 'Save as plan'}
              </Button>
            </div>
          ) : (
            <div className="border-border bg-muted/40 flex w-full max-w-md flex-col gap-2 rounded-lg border p-2.5 sm:w-[22rem]">
              <div className="text-muted-foreground text-xs">
                Editing unit on plan{' '}
                <Link to={`/vcp/plans/${planSlugParam}`} className="text-primary hover:underline">
                  {planDetailQuery.data?.name ?? planSlugParam}
                </Link>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="save-unit-label" className="text-xs">
                  Site label
                </Label>
                <Input
                  id="save-unit-label"
                  className="h-8"
                  value={saveUnitLabel}
                  onChange={(e) => setSaveUnitLabel(e.target.value)}
                  placeholder="Primary site"
                />
              </div>
            </div>
          )}
          {saveMessage != null ? (
            <p className="text-xs text-emerald-700 dark:text-emerald-400">{saveMessage}</p>
          ) : null}
          {saveError != null ? <p className="text-destructive text-xs">{saveError}</p> : null}
        </div>
      }
      meta={meta}
      base={base}
      difficulty={difficulty}
      onDifficultyChange={(key, value) =>
        setDifficulty((d) => (d == null ? d : { ...d, [key]: value }))
      }
      onDifficultyReset={() => setDifficulty({ ...meta.defaultDifficulty })}
      scenarios={scenarios}
      activeId={activeId}
      onActiveIdChange={setActiveId}
      onAddScenario={addScenario}
      onDeleteScenario={delScenario}
      onRenameScenario={renameScenario}
      onEditValue={editValue}
      onResetScenarioVal={(id, key) => updScenarioVal(id, key, '')}
      onDeclineIsAnnualChange={(annual) => setLever('declineIsAnnual', annual)}
      projectionMonths={projectionMonths}
      onProjectionMonthsChange={setProjectionMonths}
      tornadoPct={tornadoPct}
      onTornadoPctChange={setTornadoPct}
      chartMode={chartMode}
      onChartModeChange={setChartMode}
      showDifficulty={showDifficulty}
      onShowDifficultyChange={setShowDifficulty}
      simData={simQuery.data}
      simLoading={simQuery.isLoading}
      simFetching={simQuery.isFetching}
      simError={simQuery.error instanceof Error ? simQuery.error : null}
      mode="calculator"
      throughputSource={throughputSource}
    />
  )
}
