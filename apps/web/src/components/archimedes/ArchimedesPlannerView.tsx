import { ARCHIMEDES_SCENARIO_COLORS } from '@/components/archimedes/archimedesScenarioColors'
import { ArchimedesWorkspace, type LeverEditKey } from '@/components/archimedes/ArchimedesWorkspace'
import type { ArchimedesChartMode } from '@/components/archimedes/ArchimedesProjectionChart'
import type { ArchimedesDifficulty } from '@/components/archimedes/ArchimedesLeverRow'
import {
  improvedLeverScenarioName,
  improvedLeverValue,
} from '@/components/archimedes/improvedLeverValue'
import { useArchimedesMetaQuery } from '@/hooks/useArchimedesMeta'
import { useArchimedesPlannerActuals } from '@/hooks/useArchimedesPlannerActuals'
import { useArchimedesPlannerSimulate } from '@/hooks/useArchimedesPlannerSimulate'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@quiver/core-ui/components/ui/toggle-group'
import {
  ARCHIMEDES_LEVER_DEFINITION_BY_KEY,
  ARCHIMEDES_LEVER_DEFINITIONS,
  isLeverImprovementNoop,
  type ArchimedesInputs,
  type ArchimedesLeverKey,
  type ArchimedesPlannerSimulateRequest,
  type ArchimedesScenarioInput,
  type ArchimedesThroughputSource,
  type VcpActualsHorizon,
} from '@quiver/types'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

function formatPeriodLabel(
  periodStart: string,
  periodEnd: string,
  practiceOrgCount: number,
): string {
  const orgLabel = practiceOrgCount === 1 ? '1 practice org' : `${practiceOrgCount} practice orgs`
  return `${periodStart} → ${periodEnd} · ${orgLabel}`
}

export function ArchimedesPlannerView() {
  const metaQuery = useArchimedesMetaQuery()
  const meta = metaQuery.data

  const [actualsHorizon, setActualsHorizon] = useState<VcpActualsHorizon>('T12')
  const [overrides, setOverrides] = useState<Partial<ArchimedesInputs>>({})
  const [hydratedBase, setHydratedBase] = useState<ArchimedesInputs | null>(null)
  const [pulledKeys, setPulledKeys] = useState<ArchimedesLeverKey[]>([])
  const [periodStart, setPeriodStart] = useState<string | null>(null)
  const [periodEnd, setPeriodEnd] = useState<string | null>(null)
  const [practiceOrgCount, setPracticeOrgCount] = useState<number | null>(null)

  const [difficulty, setDifficulty] = useState<Record<
    ArchimedesLeverKey,
    ArchimedesDifficulty
  > | null>(null)
  const [scenarios, setScenarios] = useState<ArchimedesScenarioInput[]>([])
  const [activeId, setActiveId] = useState<string>('actuals')
  const [projectionMonths, setProjectionMonths] = useState<12 | 24 | 36 | 60>(36)
  const [tornadoPct, setTornadoPct] = useState<5 | 10 | 20>(10)
  const [chartMode, setChartMode] = useState<ArchimedesChartMode>('cumRev')
  const [showDifficulty, setShowDifficulty] = useState(false)
  // Demand-driven by default: the user enters New private-pay / New TPA patient counts
  // and the engine derives the mix % from them. Editing Provider hours used opts into
  // hours-driven mode (patient volume scaled from hours + mix).
  const [throughputSource, setThroughputSource] = useState<ArchimedesThroughputSource>('demand')
  const writingBack = useRef(false)

  const actualsQuery = useArchimedesPlannerActuals(actualsHorizon)

  useEffect(() => {
    if (meta == null || difficulty != null) return
    setDifficulty({ ...meta.defaultDifficulty })
  }, [meta, difficulty])

  const simulateRequest = useMemo((): ArchimedesPlannerSimulateRequest | null => {
    if (difficulty == null) return null
    return {
      horizon: actualsHorizon,
      overrides,
      scenarios,
      projectionMonths,
      tornadoPct,
      difficulty,
      includeSensitivity: true,
      throughputSource,
    }
  }, [
    actualsHorizon,
    overrides,
    scenarios,
    projectionMonths,
    tornadoPct,
    difficulty,
    throughputSource,
  ])

  const simQuery = useArchimedesPlannerSimulate(simulateRequest)

  useEffect(() => {
    const data = simQuery.data
    if (data == null) return
    setHydratedBase(data.hydratedBase)
    setPulledKeys(data.pulledKeys)
    setPeriodStart(data.periodStart)
    setPeriodEnd(data.periodEnd)
    setPracticeOrgCount(data.practiceOrgCount)
  }, [simQuery.data])

  const base = useMemo((): ArchimedesInputs | null => {
    if (hydratedBase == null) return null
    return { ...hydratedBase, ...overrides }
  }, [hydratedBase, overrides])

  const setLever = useCallback(
    (key: keyof ArchimedesInputs, value: number | boolean) => {
      setOverrides((prev) => {
        const next = { ...prev }
        if (hydratedBase != null && hydratedBase[key] === value) {
          delete next[key]
        } else {
          ;(next as Record<string, number | boolean>)[key] = value
        }
        return next
      })
    },
    [hydratedBase],
  )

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
    (targetId: string, key: LeverEditKey, value: number | boolean) => {
      if (targetId === 'actuals' || targetId === 'max') return
      if (key === 'usedHours') setThroughputSource('hours')
      if (key === 'availNew' || key === 'tpaNew') setThroughputSource('demand')
      if (targetId === 'base') {
        if (key !== 'tpaEnabled' && key !== 'usedHours' && pulledKeys.includes(key)) return
        setLever(key, value)
      } else {
        updScenarioVal(targetId, key, value)
      }
    },
    [pulledKeys, setLever, updScenarioVal],
  )

  // Two-way link on scenario tabs only (system tabs are read-only / descriptive).
  useEffect(() => {
    const data = simQuery.data
    if (data == null || base == null || writingBack.current) return
    if (activeId === 'actuals' || activeId === 'max') return

    const sim = data.scenarios.find((s) => s.id === activeId)?.sim
    if (sim == null) return
    const scn = scenarios.find((s) => s.id === activeId)
    if (scn == null) return

    writingBack.current = true
    try {
      if (throughputSource === 'hours') {
        const nextPriv = Math.round(sim.availNewResolved * 10) / 10
        const nextTpa = Math.round(sim.tpaNewResolved * 10) / 10
        const curPriv = (scn.vals.availNew as number | undefined) ?? base.availNew
        const curTpa = (scn.vals.tpaNew as number | undefined) ?? base.tpaNew
        if (Math.abs(curPriv - nextPriv) > 0.05) updScenarioVal(activeId, 'availNew', nextPriv)
        if (Math.abs(curTpa - nextTpa) > 0.05) updScenarioVal(activeId, 'tpaNew', nextTpa)
      } else {
        const nextUsed = Math.round(sim.usedHoursResolved * 10) / 10
        const curUsed = (scn.vals.usedHours as number | undefined) ?? base.usedHours
        if (Math.abs(curUsed - nextUsed) > 0.05) updScenarioVal(activeId, 'usedHours', nextUsed)
      }
    } finally {
      queueMicrotask(() => {
        writingBack.current = false
      })
    }
  }, [simQuery.data, throughputSource, activeId, base, scenarios, updScenarioVal])

  const addScenario = useCallback(() => {
    const id = `scn-${Date.now()}`
    const color = ARCHIMEDES_SCENARIO_COLORS[scenarios.length % ARCHIMEDES_SCENARIO_COLORS.length]!
    setScenarios((s) => [...s, { id, name: `Scenario ${s.length + 1}`, color, vals: {} }])
    setActiveId(id)
    // New scenarios start demand-driven: the entered New private-pay / New TPA opportunity
    // counts are used as-is and any excess beyond capacity surfaces as wasted opps. Editing
    // Provider hours used opts a scenario into hours-driven mode.
    setThroughputSource('demand')
  }, [scenarios.length])

  const delScenario = useCallback(
    (id: string) => {
      setScenarios((l) => l.filter((s) => s.id !== id))
      if (activeId === id) setActiveId('actuals')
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
        },
      ])
      setActiveId(newId)
      setThroughputSource('demand')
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
        },
      ])
      setActiveId(id)
      setThroughputSource('demand')
    },
    [base, scenarios, tornadoPct],
  )

  const onActualsHorizonChange = useCallback((value: string) => {
    if (value !== 'T3' && value !== 'T12') return
    setActualsHorizon(value)
    setOverrides({})
    setHydratedBase(null)
    setPulledKeys([])
    setPeriodStart(null)
    setPeriodEnd(null)
    setPracticeOrgCount(null)
    setActiveId('actuals')
  }, [])

  if (metaQuery.isLoading || difficulty == null) {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 py-16">
        <Spinner className="size-5" />
        <span className="text-muted-foreground text-sm">Loading planner…</span>
      </div>
    )
  }

  if (metaQuery.isError || meta == null) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load planner</AlertTitle>
        <AlertDescription>
          {metaQuery.error instanceof Error
            ? metaQuery.error.message
            : 'Failed to load Archimedes metadata.'}
        </AlertDescription>
      </Alert>
    )
  }

  if (base == null) {
    if (simQuery.isError) {
      return (
        <Alert variant="destructive">
          <AlertTitle>Could not hydrate org actuals</AlertTitle>
          <AlertDescription>
            {simQuery.error instanceof Error
              ? simQuery.error.message
              : 'Failed to load planner actuals.'}
          </AlertDescription>
        </Alert>
      )
    }
    return (
      <div className="flex flex-1 items-center justify-center gap-2 py-16">
        <Spinner className="size-5" />
        <span className="text-muted-foreground text-sm">Hydrating org actuals…</span>
      </div>
    )
  }

  const subtitle =
    periodStart != null && periodEnd != null && practiceOrgCount != null
      ? formatPeriodLabel(periodStart, periodEnd, practiceOrgCount)
      : undefined

  return (
    <ArchimedesWorkspace
      title="VCP Planner"
      description="Start from measured clinic actuals, see the same ratios at max utilization, then model scenarios by adjusting provider hours used and other levers."
      subtitle={subtitle}
      headerExtra={
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={actualsHorizon}
          onValueChange={onActualsHorizonChange}
          aria-label="Actuals horizon"
        >
          <ToggleGroupItem value="T3">T3</ToggleGroupItem>
          <ToggleGroupItem value="T12">T12</ToggleGroupItem>
        </ToggleGroup>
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
      onDeclineIsAnnualChange={(annual) => {
        if (pulledKeys.includes('declineRate')) return
        setLever('declineIsAnnual', annual)
      }}
      onCreateScenarioFromLever={createScenarioFromLever}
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
      lockedKeys={pulledKeys}
      actuals={actualsQuery.data ?? null}
      mode="planner"
      throughputSource={throughputSource}
    />
  )
}
