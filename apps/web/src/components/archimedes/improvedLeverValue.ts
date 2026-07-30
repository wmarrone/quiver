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
): string {
  const dir = ARCHIMEDES_LEVER_DEFINITION_BY_KEY[key].dir
  const sign = dir > 0 ? '+' : '−'
  return `${label} ${sign}${tornadoPct}%`
}
