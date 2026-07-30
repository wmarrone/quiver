import {
  ARCHIMEDES_LEVER_DEFINITION_BY_KEY,
  type ArchimedesInputs,
  type ArchimedesLeverKey,
} from '@quiver/types'

const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x))

/**
 * Mirror of server tornado improvement in `sensitivity.ts`:
 * move `key` by `tornadoPct`% in its lever `dir`, then clamp.
 */
export function improvedLeverValue(
  inputs: ArchimedesInputs,
  key: ArchimedesLeverKey,
  tornadoPct: number,
): number {
  const m = ARCHIMEDES_LEVER_DEFINITION_BY_KEY[key]
  const v = inputs[key]
  let nv = m.dir > 0 ? v * (1 + tornadoPct / 100) : v * (1 - tornadoPct / 100)
  nv = clamp(nv, m.min, key === 'closeRate' ? 100 : m.max)
  return nv
}

export function improvedLeverScenarioName(
  label: string,
  key: ArchimedesLeverKey,
  tornadoPct: number,
): string {
  const dir = ARCHIMEDES_LEVER_DEFINITION_BY_KEY[key].dir
  const sign = dir > 0 ? '+' : '−'
  return `${label} ${sign}${tornadoPct}%`
}
