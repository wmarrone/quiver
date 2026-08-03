import {
  ARCHIMEDES_LEVER_DEFINITION_BY_KEY,
  improvedLeverValue as improvedLeverValueShared,
  type ArchimedesLeverKey,
} from '@quiver/types'

/** Re-export shared tornado improvement math from `@quiver/types`. */
export const improvedLeverValue = improvedLeverValueShared

export function improvedLeverScenarioName(
  label: string,
  key: ArchimedesLeverKey,
  tornadoPct: number,
  sourceName?: string,
): string {
  const dir = ARCHIMEDES_LEVER_DEFINITION_BY_KEY[key].dir
  const suffix = `${label} ${dir > 0 ? '+' : '−'}${tornadoPct}%`
  return sourceName == null ? suffix : `${sourceName} + ${suffix}`
}
