import { ARCHIMEDES_SCENARIO_COLORS } from '@/components/vcp/archimedesScenarioColors'
import { ArchimedesWorkspace, type LeverEditKey } from '@/components/vcp/ArchimedesWorkspace'
import type { ArchimedesChartMode } from '@/components/vcp/ArchimedesProjectionChart'
import type { ArchimedesDifficulty } from '@/components/vcp/ArchimedesLeverRow'
import { improvedLeverScenarioName, improvedLeverValue } from '@/lib/archimedes/improvedLeverValue'
import { toScenarioSimInputs } from '@/lib/archimedes/toScenarioSimInputs'
import { useArchimedesMetaQuery } from '@/hooks/useArchimedesMeta'
import {
  useArchimedesPlannerActuals,
  type ArchimedesPlannerActualsScope,
} from '@/hooks/useArchimedesPlannerActuals'
import { useArchimedesSimulate } from '@/hooks/useArchimedesSimulate'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { useOpsScopePracticesQuery } from '@/hooks/useOpsScopePractices'
import { useSessionQuery } from '@/hooks/useSession'
import { useVcpPlanDetailQuery, useVcpPlanMutations } from '@/hooks/useVcpPlans'
import { canCreateVcpPlanFromActuals, canPersistVcpPlans } from '@/lib/vcpPlanAccess'
import { vcpPlansPaths } from '@/lib/vcpPlansPaths'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import {
  ARCHIMEDES_LEVER_DEFINITION_BY_KEY,
  ARCHIMEDES_LEVER_DEFINITIONS,
  addPlanMonths,
  currentPlanMonth,
  formatPlanMonthLabel,
  isLeverImprovementNoop,
  monthKey,
  normalizeVcpPlanActiveScenarioId,
  parseMonthKey,
  startDateFromPlanMonth,
  vcpPlanUnitCanAuthorMonthly,
  type ArchimedesInputs,
  type ArchimedesLeverKey,
  type ArchimedesScenarioInput,
  type ArchimedesSimulateRequest,
  type ArchimedesThroughputSource,
  type VcpMonthlyDriverKey,
  type VcpPlanUnitModel,
  type VcpPlanUnitResponse,
} from '@quiver/types'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { VcpMonthlyDriverModal } from '@/components/vcp/VcpMonthlyDriverModal'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'

function trailingActualsScopeForUnit(
  unit: Pick<VcpPlanUnitResponse, 'unattributed' | 'locationId' | 'operatingUnitSlug'>,
): ArchimedesPlannerActualsScope | null {
  if (unit.unattributed) return { locationId: 0 }
  if (unit.locationId != null) return { locationId: unit.locationId }
  if (unit.operatingUnitSlug != null && unit.operatingUnitSlug.length > 0) {
    return { operatingUnitSlug: unit.operatingUnitSlug }
  }
  return null
}

function UnitRouteAlert({
  title,
  detail,
  backHref,
  backLabel,
}: {
  title: string
  detail: string
  backHref: string
  backLabel: string
}) {
  return (
    <Alert variant="destructive">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        <span>{detail}</span>
        <Link to={backHref}>{backLabel}</Link>
      </AlertDescription>
    </Alert>
  )
}

function trailingActualsScopeLabel(
  unit: Pick<
    VcpPlanUnitResponse,
    | 'unattributed'
    | 'locationId'
    | 'locationName'
    | 'operatingUnitSlug'
    | 'operatingUnitName'
    | 'label'
  >,
): string | undefined {
  if (unit.locationId != null && !unit.unattributed) {
    const name = unit.locationName?.trim()
    return name != null && name.length > 0 ? name : unit.label
  }
  if (unit.operatingUnitSlug != null && unit.operatingUnitSlug.length > 0) {
    const name = unit.operatingUnitName?.trim()
    return name != null && name.length > 0 ? name : unit.label
  }
  return undefined
}

export function ArchimedesCalculatorView() {
  const metaQuery = useArchimedesMetaQuery()
  const meta = metaQuery.data
  const [searchParams] = useSearchParams()
  const params = useParams<{ slug?: string; planSlug?: string; unitSlug?: string }>()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const routeUnitSlug = params.unitSlug
  const onUnitRoute = routeUnitSlug != null && routeUnitSlug.length > 0
  const planSlugParam = onUnitRoute
    ? (params.planSlug ?? params.slug)
    : (searchParams.get('planSlug') ?? undefined)
  const unitSlugParam = onUnitRoute ? routeUnitSlug : (searchParams.get('unitSlug') ?? undefined)
  const planDetailQuery = useVcpPlanDetailQuery(planSlugParam)
  const planMutations = useVcpPlanMutations(planSlugParam)
  const createMutations = useVcpPlanMutations()
  const featureAccess = useFeatureAccessQuery()
  const session = useSessionQuery()
  const opsScope = useOpsScopePracticesQuery(planSlugParam != null)
  const editingUnitForActuals = planDetailQuery.data?.units.find((u) => u.slug === unitSlugParam)
  const trailingActualsScope =
    editingUnitForActuals != null ? trailingActualsScopeForUnit(editingUnitForActuals) : null
  const canReadTrailingActuals = canCreateVcpPlanFromActuals({
    features: featureAccess.data,
    nonclinicalScopeKind: session.data?.principal.nonclinicalScopeKind,
    operationalScopeOrgCount: opsScope.data?.operationalScopeOrgCount,
    opsScopeReady: opsScope.isSuccess,
  })
  const trailingActualsQuery = useArchimedesPlannerActuals(
    planDetailQuery.data?.kind === 'planner' &&
      trailingActualsScope != null &&
      canReadTrailingActuals,
    trailingActualsScope ?? undefined,
  )
  const canPersistPlans = canPersistVcpPlans(
    featureAccess.data,
    session.data?.principal.nonclinicalScopeKind,
  )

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
  const [showSavePlan, setShowSavePlan] = useState(false)
  const [throughputSource, setThroughputSource] = useState<ArchimedesThroughputSource>('hours')
  const [savePlanName, setSavePlanName] = useState('')
  const [saveStartMonth, setSaveStartMonth] = useState(() => monthKey(currentPlanMonth()))
  const [saveUnitLabel, setSaveUnitLabel] = useState('Primary site')
  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [monthlyOpen, setMonthlyOpen] = useState(false)
  const [monthlyLever, setMonthlyLever] = useState<VcpMonthlyDriverKey>('availNew')
  const [monthlyTab, setMonthlyTab] = useState<'drivers' | 'outputs'>('drivers')
  const writingBack = useRef(false)
  const hydratedUnitKey = useRef<string | null>(null)

  useEffect(() => {
    if (onUnitRoute) return
    if (meta == null || base != null) return
    // Calculator-specific starting values (Planner hydrates these from actuals).
    setBase({ ...meta.defaults, timeNewHelped: 120, tpaTimeHelped: 90, atp: 3650 })
    setDifficulty({ ...meta.defaultDifficulty })
  }, [onUnitRoute, meta, base])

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
    setDifficulty({ ...meta.defaultDifficulty, ...model.difficulty })
    if (model.tornadoPct != null) setTornadoPct(model.tornadoPct)
    if (model.throughputSource != null) setThroughputSource(model.throughputSource)
    setSaveUnitLabel(unit.label)
    hydratedUnitKey.current = key
  }, [planSlugParam, unitSlugParam, planDetailQuery.data, meta])

  const simulateRequest = useMemo((): ArchimedesSimulateRequest | null => {
    if (base == null || difficulty == null) return null
    return {
      base,
      scenarios: toScenarioSimInputs(scenarios),
      horizon: projectionMonths,
      tornadoPct,
      difficulty,
      includeSensitivity: true,
      throughputSource,
    }
  }, [base, scenarios, projectionMonths, tornadoPct, difficulty, throughputSource])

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

  const setScenarioThroughput = useCallback((id: string, source: ArchimedesThroughputSource) => {
    setScenarios((list) => list.map((s) => (s.id === id ? { ...s, throughputSource: source } : s)))
  }, [])

  const editValue = useCallback(
    (targetId: string, key: LeverEditKey, value: number | boolean) => {
      if (targetId === 'base') {
        if (key === 'usedHours') setThroughputSource('hours')
        if (key === 'availNew' || key === 'tpaNew') setThroughputSource('demand')
        setLever(key, value)
      } else {
        if (key === 'usedHours') setScenarioThroughput(targetId, 'hours')
        if (key === 'availNew' || key === 'tpaNew') setScenarioThroughput(targetId, 'demand')
        updScenarioVal(targetId, key, value)
      }
    },
    [setLever, setScenarioThroughput, updScenarioVal],
  )

  // Two-way hours↔demand link via server echo.
  useEffect(() => {
    const data = simQuery.data
    if (data == null || base == null || writingBack.current) return

    // Never fall back to Baseline when the active row is a scenario — a newly
    // created scenario is not in the cached response yet, and writing Baseline
    // echoes would wipe the seeded lever override.
    const sim = activeId === 'base' ? data.base : data.scenarios.find((s) => s.id === activeId)?.sim
    if (sim == null) return

    const scn = activeId === 'base' ? null : scenarios.find((s) => s.id === activeId)
    const activeSource =
      activeId === 'base' ? throughputSource : (scn?.throughputSource ?? throughputSource)

    writingBack.current = true
    try {
      if (activeSource === 'hours') {
        const nextPriv = Math.round(sim.availNewResolved * 10) / 10
        const nextTpa = Math.round(sim.tpaNewResolved * 10) / 10
        if (activeId === 'base') {
          if (Math.abs(base.availNew - nextPriv) > 0.05 || Math.abs(base.tpaNew - nextTpa) > 0.05) {
            setBase((b) => (b == null ? b : { ...b, availNew: nextPriv, tpaNew: nextTpa }))
          }
        } else {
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
    setScenarios((s) => [
      ...s,
      { id, name: `Scenario ${s.length + 1}`, color, vals: {}, throughputSource: 'hours' },
    ])
    setActiveId(id)
  }, [scenarios.length])

  const delScenario = useCallback(
    (id: string) => {
      setScenarios((l) => l.filter((s) => s.id !== id))
      if (activeId === id) setActiveId('base')
    },
    [activeId],
  )

  const duplicateScenario = useCallback(
    (id: string) => {
      const source = scenarios.find((s) => s.id === id)
      if (source == null) return
      const newId = `scn-${Date.now()}`
      const color =
        ARCHIMEDES_SCENARIO_COLORS[scenarios.length % ARCHIMEDES_SCENARIO_COLORS.length]!
      setScenarios((list) => [
        ...list,
        {
          id: newId,
          name: `${source.name} (copy)`,
          color,
          vals: { ...source.vals },
          throughputSource: source.throughputSource ?? 'hours',
        },
      ])
      setActiveId(newId)
    },
    [scenarios],
  )

  const renameScenario = useCallback((id: string, name: string) => {
    setScenarios((l) => l.map((s) => (s.id === id ? { ...s, name } : s)))
  }, [])

  const changeScenarioColor = useCallback((id: string, color: string) => {
    setScenarios((l) => l.map((s) => (s.id === id ? { ...s, color } : s)))
  }, [])

  const sourceInputsById = useMemo(() => {
    const m = new Map<string, ArchimedesInputs>()
    if (base == null) return m
    m.set('base', base)
    for (const s of scenarios) m.set(s.id, { ...base, ...s.vals } as ArchimedesInputs)
    return m
  }, [base, scenarios])

  const noopLeverKeysBySource = useMemo(() => {
    const m = new Map<string, ReadonlySet<ArchimedesLeverKey>>()
    for (const [id, inputs] of sourceInputsById) {
      m.set(
        id,
        new Set(
          ARCHIMEDES_LEVER_DEFINITIONS.filter((d) =>
            isLeverImprovementNoop(inputs, d.key, tornadoPct),
          ).map((d) => d.key),
        ),
      )
    }
    return m
  }, [sourceInputsById, tornadoPct])

  const createScenarioFromLever = useCallback(
    (key: ArchimedesLeverKey, sourceId: string) => {
      if (base == null) return
      const sourceScn =
        sourceId === 'base' ? null : (scenarios.find((s) => s.id === sourceId) ?? null)
      const sourceInputs =
        sourceScn == null ? base : ({ ...base, ...sourceScn.vals } as ArchimedesInputs)
      if (isLeverImprovementNoop(sourceInputs, key, tornadoPct)) return
      const nv = improvedLeverValue(sourceInputs, key, tornadoPct)
      const vals: ArchimedesScenarioInput['vals'] =
        sourceScn == null ? { [key]: nv } : { ...sourceScn.vals, [key]: nv }
      const id = `scn-${Date.now()}`
      const color =
        ARCHIMEDES_SCENARIO_COLORS[scenarios.length % ARCHIMEDES_SCENARIO_COLORS.length]!
      const label = ARCHIMEDES_LEVER_DEFINITION_BY_KEY[key].label
      setScenarios((list) => [
        ...list,
        {
          id,
          name: improvedLeverScenarioName(label, key, tornadoPct, sourceScn?.name),
          color,
          vals,
          // Demand mode so the seeded lever improvement is not re-solved away.
          throughputSource: 'demand',
        },
      ])
      setActiveId(id)
    },
    [base, scenarios, tornadoPct],
  )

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
    const start = parseMonthKey(saveStartMonth)
    if (model == null || name.length === 0 || start == null) return
    setSaveError(null)
    setSaveMessage(null)
    try {
      const detail = await createMutations.createPlan.mutateAsync({
        name,
        kind: 'calculator',
        startDate: startDateFromPlanMonth(start),
        projectionMonths,
        defaultModel: model,
        initialUnit: {
          label: saveUnitLabel.trim() || 'Primary site',
          model,
        },
      })
      setSaveMessage(`Saved plan “${detail.name}”.`)
      void navigate(vcpPlansPaths(pathname).detailPath(detail.slug))
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save plan')
    }
  }

  const onSaveToUnit = async () => {
    if (planSlugParam == null || unitSlugParam == null) return
    const editingPlan = planDetailQuery.data
    if (
      editingPlan != null &&
      (editingPlan.status === 'active' || editingPlan.status === 'closed') &&
      editingPlan.draftRevisionNumber == null
    ) {
      setSaveError('This plan is frozen. Start a draft revision on Plan Details before saving.')
      return
    }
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

  const unitMissing =
    onUnitRoute &&
    planDetailQuery.isSuccess &&
    !planDetailQuery.data.units.some((u) => u.slug === unitSlugParam)
  const planBack =
    planSlugParam != null
      ? {
          href: vcpPlansPaths(pathname).detailPath(planSlugParam),
          label: 'Back to plan',
        }
      : { href: vcpPlansPaths(pathname).listPath, label: 'Back to plans' }
  if (onUnitRoute && !planDetailQuery.isLoading && planSlugParam == null) {
    return (
      <UnitRouteAlert
        title="Could not open this plan"
        detail="This address does not include a plan."
        backHref={planBack.href}
        backLabel={planBack.label}
      />
    )
  }
  if (onUnitRoute && planDetailQuery.isError) {
    return (
      <UnitRouteAlert
        title="Could not open this plan"
        detail={
          planDetailQuery.error instanceof Error
            ? planDetailQuery.error.message
            : 'This plan could not be loaded.'
        }
        backHref={planBack.href}
        backLabel={planBack.label}
      />
    )
  }
  if (unitMissing) {
    return (
      <UnitRouteAlert
        title="Site not on this plan"
        detail="This plan does not include that site."
        backHref={planBack.href}
        backLabel={planBack.label}
      />
    )
  }

  const unitRouteKey =
    onUnitRoute && planSlugParam != null && unitSlugParam != null
      ? `${planSlugParam}:${unitSlugParam}`
      : null
  const awaitingUnitHydration = unitRouteKey != null && hydratedUnitKey.current !== unitRouteKey

  if (metaQuery.isLoading || awaitingUnitHydration || (meta != null && base == null)) {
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
  const editingUnit = planDetailQuery.data?.units.find((u) => u.slug === unitSlugParam)
  const activeScenario = scenarios.find((s) => s.id === activeId)
  const canSetEndMonth = editingExisting && activeScenario != null
  const canAuthorMonthly =
    canSetEndMonth &&
    editingUnit != null &&
    vcpPlanUnitCanAuthorMonthly(editingUnit) &&
    planDetailQuery.data?.startDate != null
  const isVirtualPlan =
    planDetailQuery.data?.kind === 'calculator' ||
    (editingUnit != null &&
      editingUnit.locationId == null &&
      editingUnit.unattributed !== true &&
      editingUnit.operatingUnitId == null &&
      editingUnit.targetOrgId == null)

  const openMonthly = (key: VcpMonthlyDriverKey, tab: 'drivers' | 'outputs') => {
    setMonthlyLever(key)
    setMonthlyTab(tab)
    setMonthlyOpen(true)
  }

  const monthlyLeverLabel =
    monthlyLever === 'tpaEnabled'
      ? 'TPA enabled'
      : ARCHIMEDES_LEVER_DEFINITION_BY_KEY[monthlyLever].label

  return (
    <>
      {!editingExisting && canPersistPlans ? (
        <Dialog open={showSavePlan} onOpenChange={setShowSavePlan}>
          <DialogContent className="sm:max-w-md" showCloseButton>
            <DialogHeader>
              <DialogTitle>Save as plan</DialogTitle>
              <DialogDescription>
                Create a plan from your current calculator baseline and scenarios.
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="save-plan-name">Plan name</Label>
                <Input
                  id="save-plan-name"
                  value={savePlanName}
                  onChange={(e) => setSavePlanName(e.target.value)}
                  placeholder="FY27 model"
                  autoFocus
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="save-start-month">Start month</Label>
                <Input
                  id="save-start-month"
                  type="month"
                  value={saveStartMonth}
                  onChange={(e) => setSaveStartMonth(e.target.value)}
                />
                {(() => {
                  const start = parseMonthKey(saveStartMonth)
                  if (start == null) return null
                  return (
                    <p className="text-muted-foreground text-xs">
                      Ends {formatPlanMonthLabel(addPlanMonths(start, projectionMonths - 1))}
                    </p>
                  )
                })()}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="save-unit-label">Site label</Label>
                <Input
                  id="save-unit-label"
                  value={saveUnitLabel}
                  onChange={(e) => setSaveUnitLabel(e.target.value)}
                  placeholder="Primary site"
                />
              </div>
              {saveError != null ? <p className="text-destructive text-sm">{saveError}</p> : null}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowSavePlan(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={
                  savePlanName.trim().length === 0 ||
                  parseMonthKey(saveStartMonth) == null ||
                  savePending
                }
                onClick={() => void onSaveAsPlan()}
              >
                {savePending ? <Spinner className="size-4" /> : 'Save as plan'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {canSetEndMonth && activeScenario != null ? (
        <div className="flex flex-col items-end gap-1">
          <div className="flex flex-wrap items-end justify-end gap-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="scenario-end-month">Last operating month</Label>
              <Input
                id="scenario-end-month"
                type="month"
                value={activeScenario.endMonth != null ? monthKey(activeScenario.endMonth) : ''}
                onChange={(e) => {
                  const parsed = parseMonthKey(e.target.value)
                  setScenarios((prev) =>
                    prev.map((s) =>
                      s.id === activeScenario.id ? { ...s, endMonth: parsed ?? undefined } : s,
                    ),
                  )
                }}
              />
            </div>
            {canAuthorMonthly ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => openMonthly('availNew', 'outputs')}
              >
                Committed targets
              </Button>
            ) : null}
          </div>
          <p className="text-muted-foreground max-w-md text-right text-xs">
            Closure stops Archimedes revenue after this month. It is not a margin or cash view.
          </p>
        </div>
      ) : null}

      {canAuthorMonthly && activeScenario != null && planDetailQuery.data?.startDate != null ? (
        <VcpMonthlyDriverModal
          open={monthlyOpen}
          onOpenChange={setMonthlyOpen}
          scenario={activeScenario}
          startDate={planDetailQuery.data.startDate}
          projectionMonths={planDetailQuery.data.projectionMonths}
          planStatus={planDetailQuery.data.status}
          leverKey={monthlyLever}
          leverLabel={monthlyLeverLabel}
          initialTab={monthlyTab}
          goalValue={
            monthlyLever === 'tpaEnabled'
              ? 0
              : typeof activeScenario.vals[monthlyLever] === 'number'
                ? (activeScenario.vals[monthlyLever] as number)
                : Number(base[monthlyLever] ?? 0)
          }
          hoursNull={editingUnit?.unattributed === true}
          onChange={(next) => {
            setScenarios((prev) => prev.map((s) => (s.id === next.id ? next : s)))
          }}
        />
      ) : null}

      <ArchimedesWorkspace
        title="VCP Calculator"
        description="Model clinic revenue and find the levers that move it most. Use provider hours used to see what happens when empty schedule slots are filled — capacity is the hidden constraint."
        subtitle={
          editingExisting ? (
            <>
              Editing unit on plan{' '}
              <Link
                to={
                  planSlugParam != null
                    ? vcpPlansPaths(pathname).detailPath(planSlugParam)
                    : '/vcp/plans'
                }
                className="text-primary hover:underline"
              >
                {planDetailQuery.data?.name?.trim() || '—'}
              </Link>
              {isVirtualPlan ? (
                <span className="text-muted-foreground">
                  {' '}
                  · Virtual plan — later tracking cannot attach clinic actuals to unbound sites.
                </span>
              ) : null}
              {saveMessage != null ? (
                <span className="text-forest-700 dark:text-forest-400"> · {saveMessage}</span>
              ) : null}
              {saveError != null ? <span className="text-destructive"> · {saveError}</span> : null}
            </>
          ) : saveMessage != null || saveError != null ? (
            <>
              {saveMessage != null ? (
                <span className="text-forest-700 dark:text-forest-400">{saveMessage}</span>
              ) : null}
              {saveError != null ? <span className="text-destructive">{saveError}</span> : null}
            </>
          ) : undefined
        }
        headerExtra={
          !canPersistPlans ? undefined : !editingExisting ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setSaveError(null)
                setShowSavePlan(true)
              }}
            >
              Save as plan
            </Button>
          ) : (
            <>
              <Input
                id="save-unit-label"
                className="h-8 w-40"
                value={saveUnitLabel}
                onChange={(e) => setSaveUnitLabel(e.target.value)}
                placeholder="Site label"
                aria-label="Site label"
              />
              <Button
                type="button"
                size="sm"
                disabled={savePending}
                onClick={() => void onSaveToUnit()}
              >
                {savePending ? <Spinner className="size-4" /> : 'Save to plan unit'}
              </Button>
            </>
          )
        }
        meta={meta}
        base={base}
        difficulty={difficulty}
        onDifficultyChange={(key, value) =>
          setDifficulty((d) => (d == null ? d : { ...d, [key]: value }))
        }
        onDifficultyReset={() => setDifficulty({ ...meta.defaultDifficulty })}
        scenarios={scenarios}
        onAddScenario={addScenario}
        onDeleteScenario={delScenario}
        onDuplicateScenario={duplicateScenario}
        onRenameScenario={renameScenario}
        onChangeScenarioColor={changeScenarioColor}
        onEditValue={editValue}
        onResetScenarioVal={(id, key) => updScenarioVal(id, key, '')}
        onDeclineIsAnnualChange={(annual) => setLever('declineIsAnnual', annual)}
        onCreateScenarioFromLever={createScenarioFromLever}
        onScheduleLever={
          canAuthorMonthly
            ? (key) => {
                if (key === 'activeDatabase') return
                openMonthly(key, 'drivers')
              }
            : undefined
        }
        noopLeverKeysBySource={noopLeverKeysBySource}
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
        actuals={trailingActualsQuery.isSuccess ? trailingActualsQuery.data : null}
        trendScopeLabel={
          editingUnitForActuals != null
            ? trailingActualsScopeLabel(editingUnitForActuals)
            : undefined
        }
        mode="calculator"
        throughputSource={throughputSource}
      />
    </>
  )
}
