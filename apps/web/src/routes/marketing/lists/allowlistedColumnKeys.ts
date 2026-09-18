import {
  isMarketingSupportListColumnKey,
  type MarketingSupportListColumnKey,
} from '@quiver/types'

/** Narrow API/string arrays to the closed column-key union (R1.1). Unknown keys drop. */
export function allowlistedColumnKeys(
  values: readonly string[],
): MarketingSupportListColumnKey[] {
  return values.filter(isMarketingSupportListColumnKey)
}
