import type {
  ArchimedesInputs,
  ArchimedesLeverKey,
  ArchimedesSensitivityBundle,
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

  // Freeze demand at the resolved mix so tornado trials measure lever impact
  // without the throughput resolver undoing demand perturbations.
  const sensitivityFor = (
    raw: ArchimedesInputs,
    source: ArchimedesThroughputSource,
  ): ArchimedesSensitivityBundle => {
    const resolved = resolveThroughputInputs(raw, horizon, source)
    return computeArchimedesSensitivity(
      { ...resolved, usedHours: 0 },
      horizon,
      tornadoPct,
      difficulty,
    )
  }

  const baseSim = simulateResolved(req.base, horizon, baseThroughputSource)
  const maxUtilization = simulateResolved(
    { ...req.base, usedHours: Math.max(0, req.base.availableHours) },
    horizon,
    'hours',
  )
  const scenarios = (req.scenarios ?? []).map((s) => {
    const raw = mergeScenarioInputs(req.base, s.vals)
    return {
      id: s.id,
      name: s.name,
      color: s.color,
      sim: simulateResolved(raw, horizon, throughputSource),
      sensitivity: includeSensitivity ? sensitivityFor(raw, throughputSource) : null,
    }
  })

  const sensitivity = includeSensitivity ? sensitivityFor(req.base, baseThroughputSource) : null

  return {
    base: baseSim,
    maxUtilization,
    scenarios,
    sensitivity,
    difficulty,
  }
}
