import type {
  ArchimedesInputs,
  ArchimedesLeverKey,
  ArchimedesSensitivityBundle,
  ArchimedesThroughputSource,
} from '@quiver/types'
import { resolveThroughputInputs } from './resolveThroughput'
import { computeArchimedesSensitivity } from './sensitivity'
import { simulateArchimedes } from './simulate'

export function mergeScenarioInputs(
  base: ArchimedesInputs,
  vals: Partial<Record<ArchimedesLeverKey | 'tpaEnabled' | 'usedHours', number | boolean>>,
): ArchimedesInputs {
  return { ...base, ...vals } as ArchimedesInputs
}

export function simulateResolved(
  inputs: ArchimedesInputs,
  horizon: number,
  throughputSource: ArchimedesThroughputSource,
) {
  const resolved = resolveThroughputInputs(inputs, horizon, throughputSource)
  return simulateArchimedes(resolved, horizon)
}

export function sensitivityFor(
  raw: ArchimedesInputs,
  source: ArchimedesThroughputSource,
  horizon: number,
  tornadoPct: number,
  difficulty: Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5>,
): ArchimedesSensitivityBundle {
  const resolved = resolveThroughputInputs(raw, horizon, source)
  return computeArchimedesSensitivity(
    { ...resolved, usedHours: 0 },
    horizon,
    tornadoPct,
    difficulty,
  )
}
