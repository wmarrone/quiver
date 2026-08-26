import type {
  ArchimedesLeverKey,
  ArchimedesSimulateRequest,
  ArchimedesSimulateResponse,
  ArchimedesThroughputSource,
} from '@quiver/types'
import { DEFAULT_DIFFICULTY } from './defaults'
import { mergeScenarioInputs, sensitivityFor, simulateResolved } from './simulateHelpers'

export function runSimulate(req: ArchimedesSimulateRequest): ArchimedesSimulateResponse {
  const horizon = req.horizon ?? 36
  const tornadoPct = req.tornadoPct ?? 10
  const includeSensitivity = req.includeSensitivity !== false
  const throughputSource: ArchimedesThroughputSource = req.throughputSource ?? 'hours'
  // The base/Current line can be pinned independently of the scenario default
  // (Planner pins it to 'demand' so Current Actuals project measured opportunity
  // counts). Falls back to throughputSource so Calculator Current tracks the
  // same hours/demand mode as the rest of the request.
  const baseThroughputSource: ArchimedesThroughputSource =
    req.baseThroughputSource ?? throughputSource
  const difficulty: Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5> = {
    ...DEFAULT_DIFFICULTY,
    ...req.difficulty,
  }

  const baseSim = simulateResolved(req.base, horizon, baseThroughputSource)
  const maxUtilization = simulateResolved(
    { ...req.base, usedHours: Math.max(0, req.base.availableHours) },
    horizon,
    'hours',
  )
  const scenarios = (req.scenarios ?? []).map((s) => {
    const raw = mergeScenarioInputs(req.base, s.vals)
    const scenarioSource = s.throughputSource ?? throughputSource
    return {
      id: s.id,
      sim: simulateResolved(raw, horizon, scenarioSource),
      sensitivity: includeSensitivity
        ? sensitivityFor(raw, scenarioSource, horizon, tornadoPct, difficulty)
        : null,
    }
  })

  const sensitivity = includeSensitivity
    ? sensitivityFor(req.base, baseThroughputSource, horizon, tornadoPct, difficulty)
    : null

  return {
    base: baseSim,
    maxUtilization,
    scenarios,
    sensitivity,
    difficulty,
  }
}
