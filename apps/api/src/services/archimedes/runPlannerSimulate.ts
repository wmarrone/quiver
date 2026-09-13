import type {
  ArchimedesLeverKey,
  ArchimedesPlannerSimulateRequest,
  ArchimedesPlannerSimulateResponse,
  ArchimedesThroughputSource,
} from '@quiver/types'
import { DEFAULT_DIFFICULTY } from './defaults'
import { mergeScenarioInputs, sensitivityFor, simulateResolved } from './simulateHelpers'

/** Planner-only simulate — does not widen {@link ArchimedesSimulateRequest}. */
export function runPlannerSimulate(
  req: ArchimedesPlannerSimulateRequest,
): ArchimedesPlannerSimulateResponse {
  const horizon = req.projectionMonths ?? 36
  const tornadoPct = req.tornadoPct ?? 10
  const includeSensitivity = req.includeSensitivity !== false
  const includeMaxUtilization = req.includeMaxUtilization !== false
  const throughputSource: ArchimedesThroughputSource = req.throughputSource ?? 'hours'
  const baseThroughputSource: ArchimedesThroughputSource =
    req.baseThroughputSource ?? throughputSource
  const difficulty: Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5> = {
    ...DEFAULT_DIFFICULTY,
    ...req.difficulty,
  }

  const baseSim = simulateResolved(req.base, horizon, baseThroughputSource)

  const maxUtilization = includeMaxUtilization
    ? simulateResolved(
        { ...req.base, usedHours: Math.max(0, req.base.availableHours) },
        horizon,
        'hours',
      )
    : undefined

  const entries = (req.entries ?? []).map((entry) => ({
    id: entry.id,
    sim: simulateResolved(entry.inputs, horizon, entry.throughputSource),
    sensitivity: includeSensitivity
      ? sensitivityFor(entry.inputs, entry.throughputSource, horizon, tornadoPct, difficulty)
      : null,
  }))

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
    ...(maxUtilization != null ? { maxUtilization } : {}),
    ...(entries.length > 0 ? { entries } : {}),
    scenarios,
    sensitivity,
    difficulty,
  }
}
