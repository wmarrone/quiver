import { distinctValues, replaceValues } from '../sql/valueMap.js'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { replaceRareValue } from './guardFrequency.js'

/** A value that appears fewer times than this is faked. */
export const RARE_BELOW = 5

export interface RareTarget {
  table: string
  column: string
  pepper: string
  maxLength: number | null
}

/**
 * Replaces every value that occurs fewer than five times with its opaque fake. The server counts
 * with a non-padding binary collation, code computes the fakes, and one UPDATE ... JOIN applies
 * them. NULL is not a value; the empty string is.
 */
export async function replaceRareInSql(conn: SqlConn, target: RareTarget): Promise<void> {
  const values = await distinctValues(conn, target, `HAVING COUNT(*) < ${RARE_BELOW}`)
  const pairs = values.map((value): [string, string] => {
    // One occurrence is below the floor, so the value is faked. The count itself does not matter.
    const fake = replaceRareValue(value, new Map([[value, 1]]), {
      pepper: target.pepper,
      table: target.table,
      column: target.column,
      maxLength: target.maxLength,
      unique: false,
    })
    return [value, fake as string]
  })
  await replaceValues(conn, target, pairs)
}
