import { ARCHIMEDES_SCENARIO_COLORS } from '@/components/archimedes/archimedesScenarioColors'
import { ArchimedesWorkspace, type LeverEditKey } from '@/components/archimedes/ArchimedesWorkspace'
import type { ArchimedesChartMode } from '@/components/archimedes/ArchimedesProjectionChart'
import type { ArchimedesDifficulty } from '@/components/archimedes/ArchimedesLeverRow'
import { useArchimedesMetaQuery } from '@/hooks/useArchimedesMeta'
import { useArchimedesSimulate } from '@/hooks/useArchimedesSimulate'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import type {
  ArchimedesInputs,
  ArchimedesLeverKey,
  ArchimedesScenarioInput,
  ArchimedesSimulateRequest,
  ArchimedesThroughputSource,
} from '@quiver/types'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

export function ArchimedesCalculatorView() {
  const metaQuery = useArchimedesMetaQuery()
  const meta = metaQuery.data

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
  const writingBack = useRef(false)

  useEffect(() => {
    if (meta == null || base != null) return
    // Calculator-specific starting values (Planner hydrates these from actuals).
    setBase({ ...meta.defaults, timeNewHelped: 120, tpaTimeHelped: 90, atp: 3650 })
    setDifficulty({ ...meta.defaultDifficulty })
  }, [meta, base])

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

  return (
    <ArchimedesWorkspace
      title="VCP Calculator"
      description="Model clinic revenue and find the levers that move it most. Use provider hours used to see what happens when empty schedule slots are filled — capacity is the hidden constraint."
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
