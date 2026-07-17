import { ARCHIMEDES_SCENARIO_COLORS } from '@/components/archimedes/archimedesScenarioColors'
import { ArchimedesWorkspace, type LeverEditKey } from '@/components/archimedes/ArchimedesWorkspace'
import type { ArchimedesChartMode } from '@/components/archimedes/ArchimedesProjectionChart'
import type { ArchimedesDifficulty } from '@/components/archimedes/ArchimedesLeverRow'
import { useArchimedesMetaQuery } from '@/hooks/useArchimedesMeta'
import { useArchimedesPlannerActuals } from '@/hooks/useArchimedesPlannerActuals'
import { useArchimedesPlannerSimulate } from '@/hooks/useArchimedesPlannerSimulate'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@quiver/core-ui/components/ui/toggle-group'
import type {
  ArchimedesInputs,
  ArchimedesLeverKey,
  ArchimedesPlannerSimulateRequest,
  ArchimedesScenarioInput,
  VcpActualsHorizon,
} from '@quiver/types'
import { useCallback, useEffect, useMemo, useState } from 'react'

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
  const [activeId, setActiveId] = useState<string>('base')
  const [projectionMonths, setProjectionMonths] = useState<12 | 24 | 36 | 60>(36)
  const [tornadoPct, setTornadoPct] = useState<5 | 10 | 20>(10)
  const [chartMode, setChartMode] = useState<ArchimedesChartMode>('cumRev')
  const [showDifficulty, setShowDifficulty] = useState(false)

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
      activeId,
      includeSensitivity: true,
    }
  }, [actualsHorizon, overrides, scenarios, projectionMonths, tornadoPct, difficulty, activeId])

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
    (key: LeverEditKey, value: number | boolean) => {
      if (activeId === 'base') {
        if (key !== 'tpaEnabled' && pulledKeys.includes(key)) return
        setLever(key, value)
      } else {
        updScenarioVal(activeId, key, value)
      }
    },
    [activeId, pulledKeys, setLever, updScenarioVal],
  )

  const addScenario = useCallback(() => {
    const id = `scn-${Date.now()}`
    const color = ARCHIMEDES_SCENARIO_COLORS[scenarios.length % ARCHIMEDES_SCENARIO_COLORS.length]!
    setScenarios((s) => [...s, { id, name: `Scenario ${s.length + 1}`, color, vals: {} }])
    setActiveId(id)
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

  const onActualsHorizonChange = useCallback((value: string) => {
    if (value !== 'T3' && value !== 'T12') return
    setActualsHorizon(value)
    setOverrides({})
    setHydratedBase(null)
    setPulledKeys([])
    setPeriodStart(null)
    setPeriodEnd(null)
    setPracticeOrgCount(null)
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
      description="Org-hydrated levers from your practice actuals — adjust what you want to plan, then project revenue under capacity constraints."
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
      activeId={activeId}
      onActiveIdChange={setActiveId}
      onAddScenario={addScenario}
      onDeleteScenario={delScenario}
      onRenameScenario={renameScenario}
      onEditValue={editValue}
      onResetScenarioVal={(id, key) => updScenarioVal(id, key, '')}
      onDeclineIsAnnualChange={(annual) => {
        if (pulledKeys.includes('declineRate')) return
        setLever('declineIsAnnual', annual)
      }}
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
      sectionIntro={{
        title: 'Your clinic & scenarios',
        body: 'Current Numbers start from org actuals for the selected T3/T12 window. Fields pulled from your data are locked on Current Numbers — add a scenario tab to change them. Unchanged scenario levers still follow current numbers.',
      }}
    />
  )
}
