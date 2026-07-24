import type {
  ArchimedesInputs,
  ArchimedesLeverKey,
  ArchimedesSimulateRequest,
  ArchimedesSimulateResponse,
  ArchimedesThroughputSource,
} from '@quiver/types'
import { DEFAULT_DIFFICULTY } from './defaults'
import { resolveThroughputInputs } from './resolveThroughput'
import { computeArchimedesSensitivity } from './sensitivity'
import { simulateArchimedes } from './simulate'

function mergeScenarioInputs(
  base: ArchimedesInputs,
  vals: Partial<Record<ArchimedesLeverKey | 'tpaEnabled' | 'usedHours', number | boolean>>,
): ArchimedesInputs {
  return { ...base, ...vals } as ArchimedesInputs
}

function simulateResolved(
  inputs: ArchimedesInputs,
  horizon: number,
  throughputSource: ArchimedesThroughputSource,
) {
  const resolved = resolveThroughputInputs(inputs, horizon, throughputSource)
  return simulateArchimedes(resolved, horizon)
}

export function runSimulate(req: ArchimedesSimulateRequest): ArchimedesSimulateResponse {
  const horizon = req.horizon ?? 36
  const tornadoPct = req.tornadoPct ?? 10
  const includeSensitivity = req.includeSensitivity !== false
  const activeId = req.activeId ?? 'base'
  const throughputSource: ArchimedesThroughputSource = req.throughputSource ?? 'hours'
  // The base/Current line can be pinned independently of the scenario-editing
  // toggle (Planner pins it to 'hours' so Current = "continue at measured used
  // hours"). Falls back to throughputSource to preserve legacy Calculator base.
  const baseThroughputSource: ArchimedesThroughputSource =
    req.baseThroughputSource ?? throughputSource
  const difficulty: Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5> = {
    ...DEFAULT_DIFFICULTY,
    ...req.difficulty,
  }

  const baseSim = simulateResolved(req.base, horizon, baseThroughputSource)
  const fullUtilization = simulateResolved(
    { ...req.base, usedHours: Math.max(0, req.base.availableHours) },
    horizon,
    'hours',
  )
  const scenarios = (req.scenarios ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    color: s.color,
    sim: simulateResolved(mergeScenarioInputs(req.base, s.vals), horizon, throughputSource),
  }))

  let sensitivity: ArchimedesSimulateResponse['sensitivity'] = null
  if (includeSensitivity) {
    const activeScn =
      activeId === 'base' || activeId === 'actuals' || activeId === 'full'
        ? null
        : (req.scenarios ?? []).find((s) => s.id === activeId)
    const activeRaw =
      activeId === 'full'
        ? { ...req.base, usedHours: Math.max(0, req.base.availableHours) }
        : activeScn
          ? mergeScenarioInputs(req.base, activeScn.vals)
          : req.base
    // Freeze demand at the resolved mix so tornado trials measure lever impact
    // without the throughput resolver undoing demand perturbations.
    const activeThroughput: ArchimedesThroughputSource =
      activeId === 'full'
        ? 'hours'
        : activeId === 'base' || activeId === 'actuals'
          ? baseThroughputSource
          : throughputSource
    const resolvedActive = resolveThroughputInputs(activeRaw, horizon, activeThroughput)
    sensitivity = computeArchimedesSensitivity(
      { ...resolvedActive, usedHours: 0 },
      horizon,
      tornadoPct,
      difficulty,
    )
  }

  return {
    base: baseSim,
    fullUtilization,
    scenarios,
    sensitivity,
    difficulty,
  }
}
