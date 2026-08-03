import {
  ARCHIMEDES_LEVER_DEFINITION_BY_KEY,
  type ArchimedesInputs,
  type ArchimedesLeverKey,
} from './levers.js'

const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x))

/**
 * Move `key` by `tornadoPct`% in its lever `dir`, then clamp to the lever range.
 * Shared by tornado sensitivity trials and "New scenario from lever".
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

/** True when improving `key` by `tornadoPct`% would leave the value unchanged. */
export function isLeverImprovementNoop(
  inputs: ArchimedesInputs,
  key: ArchimedesLeverKey,
  tornadoPct: number,
): boolean {
  return improvedLeverValue(inputs, key, tornadoPct) === inputs[key]
}
