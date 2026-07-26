import {
  ARCHIMEDES_LEVER_DEFINITIONS,
  ARCHIMEDES_TPA_LEVER_KEYS,
  type ArchimedesInputs,
  type ArchimedesLeverKey,
  type ArchimedesSensitivityRow,
} from '@quiver/types'
import { simulateArchimedes } from './simulate'

const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x))

const TPA_LEVER_KEY_SET = new Set<string>(ARCHIMEDES_TPA_LEVER_KEYS)

export type ArchimedesSensitivityResult = {
  raw: ArchimedesSensitivityRow[]
  adjusted: ArchimedesSensitivityRow[]
  tornadoPct: number
}

/**
 * Port of the Archimedes prototype tornado / sensitivity ranking.
 * Improves each eligible lever by `tornadoPct`% in its `dir` direction and
 * measures impact on cumulative revenue over the horizon.
 */
export function computeArchimedesSensitivity(
  inputs: ArchimedesInputs,
  months: number,
  tornadoPct: number,
  difficulty: Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5>,
): ArchimedesSensitivityResult {
  const baseCum = simulateArchimedes(inputs, months).cumRev
  const rows: ArchimedesSensitivityRow[] = ARCHIMEDES_LEVER_DEFINITIONS.filter(
    (m) =>
      m.key !== 'activeDatabase' &&
      m.key !== 'tpaNew' &&
      !(inputs.tpaEnabled === false && TPA_LEVER_KEY_SET.has(m.key)),
  ).map((m) => {
    const v = inputs[m.key]
    let nv = m.dir > 0 ? v * (1 + tornadoPct / 100) : v * (1 - tornadoPct / 100)
    nv = clamp(nv, m.min, m.key === 'closeRate' ? 100 : m.max)
    const sim = simulateArchimedes({ ...inputs, [m.key]: nv }, months)
    const impact = sim.cumRev - baseCum
    const diff = difficulty[m.key]
    return { key: m.key, label: m.label, impact, adjusted: impact / diff, diff }
  })

  return {
    raw: [...rows].sort((a, b) => b.impact - a.impact),
    adjusted: [...rows].sort((a, b) => b.adjusted - a.adjusted),
    tornadoPct,
  }
}
