import { ARCHIMEDES_SCENARIO_COLORS } from '@/components/vcp/archimedesScenarioColors'
import { ArchimedesPlannerBreakoutPanel } from '@/components/vcp/ArchimedesPlannerBreakoutPanel'
import { ArchimedesWorkspace, type LeverEditKey } from '@/components/vcp/ArchimedesWorkspace'
import type { ArchimedesChartMode } from '@/components/vcp/ArchimedesProjectionChart'
import type { ArchimedesDifficulty } from '@/components/vcp/ArchimedesLeverRow'
import {
  improvedLeverScenarioName,
  improvedLeverValue,
} from '@/lib/archimedes/improvedLeverValue'
import { toScenarioSimInputs } from '@/lib/archimedes/toScenarioSimInputs'
import { useArchimedesMetaQuery } from '@/hooks/useArchimedesMeta'
import { useArchimedesPlannerActuals } from '@/hooks/useArchimedesPlannerActuals'
import { useArchimedesPlannerBreakout } from '@/hooks/useArchimedesPlannerBreakout'
import { useArchimedesPlannerHydrate } from '@/hooks/useArchimedesPlannerHydrate'
import { useArchimedesPlannerSimulate } from '@/hooks/useArchimedesPlannerSimulate'
import { countBreakoutLocationScope } from '@/lib/vcp/countBreakoutLocationScope'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@quiver/core-ui/components/ui/toggle-group'
import {
  ARCHIMEDES_LEVER_DEFINITION_BY_KEY,
  ARCHIMEDES_LEVER_DEFINITIONS,
  isLeverImprovementNoop,
  type ArchimedesInputs,
  type ArchimedesLeverKey,
  type ArchimedesPlannerBreakoutNode,
  type ArchimedesPlannerSimulateRequest,
  type ArchimedesPulledKey,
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
  // Default for new scenarios that omit their own throughputSource.
  const [throughputSource, setThroughputSource] = useState<ArchimedesThroughputSource>('demand')
  const writingBack = useRef(false)

  const [workspaceMode, setWorkspaceMode] = useState<'breakout' | 'flat'>('breakout')
  const [drillNode, setDrillNode] = useState<ArchimedesPlannerBreakoutNode | null>(null)

  const breakoutQuery = useArchimedesPlannerBreakout(actualsHorizon)
  const locationScopeCount =
    breakoutQuery.data != null ? countBreakoutLocationScope(breakoutQuery.data.nodes) : 0
  const breakoutReady = breakoutQuery.isSuccess || breakoutQuery.isError
  const showBreakout =
    breakoutReady &&
    workspaceMode === 'breakout' &&
    drillNode == null &&
    locationScopeCount > 1

  const needsFlatHydrate = breakoutReady && !showBreakout && drillNode == null
  const hydrateQuery = useArchimedesPlannerHydrate(actualsHorizon, needsFlatHydrate)
  const actualsQuery = useArchimedesPlannerActuals(
    actualsHorizon,
    breakoutReady && !showBreakout && drillNode == null,
  )

  useEffect(() => {
    if (meta == null || difficulty != null) return
    setDifficulty({ ...meta.defaultDifficulty })
  }, [meta, difficulty])

  const hydratedBase =
    drillNode?.hydratedBase ?? hydrateQuery.data?.hydratedBase ?? null
  const pulledKeys = useMemo((): ArchimedesPulledKey[] => {
    if (drillNode != null) return drillNode.pulledKeys
    return hydrateQuery.data?.pulledKeys ?? []
  }, [drillNode, hydrateQuery.data?.pulledKeys])
  const periodStart = drillNode != null ? breakoutQuery.data?.periodStart ?? null : hydrateQuery.data?.periodStart ?? null
  const periodEnd = drillNode != null ? breakoutQuery.data?.periodEnd ?? null : hydrateQuery.data?.periodEnd ?? null
  const practiceOrgCount =
    drillNode != null
      ? (breakoutQuery.data?.practiceOrgCount ?? null)
      : (hydrateQuery.data?.practiceOrgCount ?? null)

  const base = useMemo((): ArchimedesInputs | null => {
    if (hydratedBase == null) return null
    return { ...hydratedBase, ...overrides }
  }, [hydratedBase, overrides])

  const simulateRequest = useMemo((): ArchimedesPlannerSimulateRequest | null => {
    if (difficulty == null || base == null) return null
    return {
      base,
      scenarios: toScenarioSimInputs(scenarios),
      projectionMonths,
      tornadoPct,
      difficulty,
      includeSensitivity: true,
      includeMaxUtilization: true,
      throughputSource,
      baseThroughputSource: 'demand',
    }
  }, [base, scenarios, projectionMonths, tornadoPct, difficulty, throughputSource])

  const simQuery = useArchimedesPlannerSimulate(showBreakout ? null : simulateRequest)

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

  const setScenarioThroughput = useCallback((id: string, source: ArchimedesThroughputSource) => {
    setScenarios((list) => list.map((s) => (s.id === id ? { ...s, throughputSource: source } : s)))
  }, [])

  const editValue = useCallback(
    (targetId: string, key: LeverEditKey, value: number | boolean) => {
      if (targetId === 'max') return
      if (targetId === 'base') {
        // Measured levers (including usedHours) are locked on Current Actuals.
        if (key !== 'tpaEnabled' && pulledKeys.includes(key as ArchimedesPulledKey)) return
        if (key === 'usedHours') setThroughputSource('hours')
        if (key === 'availNew' || key === 'tpaNew') setThroughputSource('demand')
        setLever(key, value)
      } else {
        if (key === 'usedHours') setScenarioThroughput(targetId, 'hours')
        if (key === 'availNew' || key === 'tpaNew') setScenarioThroughput(targetId, 'demand')
        updScenarioVal(targetId, key, value)
      }
    },
    [pulledKeys, setLever, setScenarioThroughput, updScenarioVal],
  )

  // Two-way link on scenario tabs only (Current Actuals is measured / partially editable).
  useEffect(() => {
    const data = simQuery.data
    if (data == null || base == null || writingBack.current) return
    if (activeId === 'base' || activeId === 'max') return

    const sim = data.scenarios.find((s) => s.id === activeId)?.sim
    if (sim == null) return
    const scn = scenarios.find((s) => s.id === activeId)
    if (scn == null) return

    const activeSource = scn.throughputSource ?? throughputSource
    writingBack.current = true
    try {
      if (activeSource === 'hours') {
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
    setScenarios((s) => [
      ...s,
      { id, name: `Scenario ${s.length + 1}`, color, vals: {}, throughputSource: 'demand' },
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
          throughputSource: source.throughputSource ?? 'demand',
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
          throughputSource: 'demand',
        },
      ])
      setActiveId(id)
    },
    [base, scenarios, tornadoPct],
  )

  const onActualsHorizonChange = useCallback((value: string) => {
    if (value !== 'T3' && value !== 'T12') return
    setActualsHorizon(value)
    setOverrides({})
    setActiveId('base')
    setDrillNode(null)
    setWorkspaceMode('breakout')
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

  if (!breakoutReady && drillNode == null && workspaceMode === 'breakout') {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 py-16">
        <Spinner className="size-5" />
        <span className="text-muted-foreground text-sm">Loading breakout…</span>
      </div>
    )
  }

  if (showBreakout) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">VCP Planner</h1>
            <p className="text-muted-foreground mt-1 max-w-2xl text-sm">
              Hierarchy breakout from measured clinic actuals. Drill into a site or open the
              scenario workspace to model levers.
            </p>
          </div>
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
        </header>
        <ArchimedesPlannerBreakoutPanel
          actualsHorizon={actualsHorizon}
          onDrillIn={(node) => {
            setDrillNode(node)
            setWorkspaceMode('flat')
            setOverrides({})
            setActiveId('base')
          }}
          onSwitchToFlat={() => setWorkspaceMode('flat')}
        />
      </div>
    )
  }

  if (base == null) {
    if (drillNode != null && breakoutQuery.isError) {
      return (
        <Alert variant="destructive">
          <AlertTitle>Could not load breakout</AlertTitle>
          <AlertDescription>
            {breakoutQuery.error instanceof Error
              ? breakoutQuery.error.message
              : 'Failed to load planner breakout.'}
          </AlertDescription>
        </Alert>
      )
    }
    if (hydrateQuery.isError) {
      return (
        <Alert variant="destructive">
          <AlertTitle>Could not hydrate org actuals</AlertTitle>
          <AlertDescription>
            {hydrateQuery.error instanceof Error
              ? hydrateQuery.error.message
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
      ? `${formatPeriodLabel(periodStart, periodEnd, practiceOrgCount)}${drillNode != null ? ` · ${drillNode.name}` : ''}`
      : undefined

  return (
    <ArchimedesWorkspace
      title="VCP Planner"
      description="Start from measured clinic actuals, see the same ratios at max utilization, then model scenarios by adjusting provider hours used and other levers."
      subtitle={subtitle}
      headerExtra={
        <>
          {locationScopeCount > 1 ? (
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground text-sm underline-offset-4 hover:underline"
              onClick={() => {
                setWorkspaceMode('breakout')
                setDrillNode(null)
                setOverrides({})
              }}
            >
              Plan breakout
            </button>
          ) : null}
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
        </>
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
