import { sqlStringList } from './sql.js'

/**
 * Adjustment types that count as a price concession. Empty until a human
 * inventories `cdr_adjustment.adjustment_type` on test and the list is
 * approved. An empty list makes every concession query match nothing, so
 * concessions are zero and the Delivered-card tie still holds.
 */
export const PRICE_CONCESSION_ADJUSTMENT_TYPES: readonly string[] = []

const ALIAS = /^[A-Za-z_][A-Za-z0-9_]*$/

/**
 * `1=0` when the list is empty (`sqlStringList` rejects an empty list).
 * Pass `types` to evaluate a list other than the shipped constant. The
 * fingerprint hashes the default.
 */
export function priceConcessionTypeSql(
  adjAlias = 'adj',
  types: readonly string[] = PRICE_CONCESSION_ADJUSTMENT_TYPES,
): string {
  if (!ALIAS.test(adjAlias)) throw new Error(`Not a SQL alias: ${adjAlias}`)
  if (types.length === 0) return '1=0'
  return `${adjAlias}.adjustment_type IN (${sqlStringList(types)})`
}
