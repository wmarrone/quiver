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
} from '@quiver/types'
import { useCallback, useEffect, useMemo, useState } from 'react'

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

  useEffect(() => {
    if (meta == null || base != null) return
    setBase({ ...meta.defaults })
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
    }
  }, [base, scenarios, projectionMonths, tornadoPct, difficulty, activeId])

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
      if (activeId === 'base') {
        setLever(key, value)
      } else {
        updScenarioVal(activeId, key, value)
      }
    },
    [activeId, setLever, updScenarioVal],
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
      description="Model clinic revenue and find the levers that move it most. Capacity is the hidden constraint — extra demand does nothing if the provider is already booked."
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
    />
  )
}
