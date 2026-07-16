import type {
  ArchimedesInputs,
  ArchimedesLeverKey,
  ArchimedesSimulateRequest,
  ArchimedesSimulateResponse,
} from '@quiver/types'
import { DEFAULT_DIFFICULTY } from './defaults'
import { computeArchimedesSensitivity } from './sensitivity'
import { simulateArchimedes } from './simulate'

function mergeScenarioInputs(
  base: ArchimedesInputs,
  vals: Partial<Record<ArchimedesLeverKey | 'tpaEnabled', number | boolean>>,
): ArchimedesInputs {
  return { ...base, ...vals } as ArchimedesInputs
}

export function runSimulate(req: ArchimedesSimulateRequest): ArchimedesSimulateResponse {
  const horizon = req.horizon ?? 36
  const tornadoPct = req.tornadoPct ?? 10
  const includeSensitivity = req.includeSensitivity !== false
  const activeId = req.activeId ?? 'base'
  const difficulty: Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5> = {
    ...DEFAULT_DIFFICULTY,
    ...req.difficulty,
  }

  const baseSim = simulateArchimedes(req.base, horizon)
  const scenarios = (req.scenarios ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    color: s.color,
    sim: simulateArchimedes(mergeScenarioInputs(req.base, s.vals), horizon),
  }))

  let sensitivity: ArchimedesSimulateResponse['sensitivity'] = null
  if (includeSensitivity) {
    const activeScn =
      activeId === 'base' ? null : (req.scenarios ?? []).find((s) => s.id === activeId)
    const activeInputs = activeScn ? mergeScenarioInputs(req.base, activeScn.vals) : req.base
    sensitivity = computeArchimedesSensitivity(activeInputs, horizon, tornadoPct, difficulty)
  }

  return {
    base: baseSim,
    scenarios,
    sensitivity,
    difficulty,
  }
}
