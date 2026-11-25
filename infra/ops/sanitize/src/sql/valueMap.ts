import { quoteIdent, type SqlConn } from '../schema-coverage/liveSchema.js'
import { inTransaction } from './paging.js'

/** Rows per INSERT into the helper table. */
export const VALUEMAP_BATCH = 5000

/** The collation every value comparison uses. It does not pad, so 'x' and 'x ' stay two values. */
export const BIN = 'COLLATE utf8mb4_0900_bin'

/**
 * Old value to new value, per table and column. Code computes the new value with the TypeScript
 * function that is the oracle, and one UPDATE ... JOIN applies the whole map. `utf8mb4_bin` would
 * pad trailing spaces, so this table uses the non-padding `utf8mb4_0900_bin`.
 */
export const VALUEMAP_SQL = `CREATE TABLE IF NOT EXISTS \`_sanitize_valuemap\` (
  \`table_name\` VARCHAR(64) NOT NULL,
  \`column_name\` VARCHAR(64) NOT NULL,
  \`old_value\` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL,
  \`new_value\` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL
)`

export interface ValueTarget {
  table: string
  column: string
}

/** The column as exact utf8mb4 text, so a number column and a text column compare the same way. */
export function exactText(columnSql: string): string {
  return `CAST(${columnSql} AS CHAR CHARACTER SET utf8mb4) ${BIN}`
}

/** Every distinct non-NULL value of the column. The empty string is a value. */
export async function distinctValues(
  conn: SqlConn,
  target: ValueTarget,
  having = '',
): Promise<string[]> {
  const column = quoteIdent(target.column)
  const [rows] = await conn.query(
    `SELECT ${exactText(column)} AS value FROM ${quoteIdent(target.table)}
      WHERE ${column} IS NOT NULL GROUP BY ${exactText(column)} ${having}`,
  )
  return (rows as { value: unknown }[]).map((row) => String(row.value))
}

async function loadPairs(
  conn: SqlConn,
  target: ValueTarget,
  pairs: readonly (readonly [string, string])[],
): Promise<void> {
  for (let start = 0; start < pairs.length; start += VALUEMAP_BATCH) {
    const slice = pairs.slice(start, start + VALUEMAP_BATCH)
    const marks = slice.map(() => '(?, ?, ?, ?)').join(', ')
    const params: string[] = []
    for (const [oldValue, next] of slice) params.push(target.table, target.column, oldValue, next)
    await conn.query(
      `INSERT INTO \`_sanitize_valuemap\` (\`table_name\`, \`column_name\`, \`old_value\`, \`new_value\`) VALUES ${marks}`,
      params,
    )
  }
}

/**
 * Writes each pair's new value into every row that holds its old value. The table is created
 * first: DDL commits, so it cannot sit inside a transaction. A value with no pair is left alone.
 */
export async function replaceValues(
  conn: SqlConn,
  target: ValueTarget,
  pairs: readonly (readonly [string, string])[],
): Promise<void> {
  await conn.query(VALUEMAP_SQL)
  await conn.query(
    'DELETE FROM `_sanitize_valuemap` WHERE `table_name` = ? AND `column_name` = ?',
    [target.table, target.column],
  )
  if (pairs.length === 0) return
  await inTransaction(conn, () => loadPairs(conn, target, pairs))
  const column = quoteIdent(target.column)
  await conn.query(
    `UPDATE ${quoteIdent(target.table)} AS c JOIN \`_sanitize_valuemap\` AS r
      ON r.\`table_name\` = ? AND r.\`column_name\` = ? AND r.\`old_value\` = ${exactText(`c.${column}`)}
      SET c.${column} = r.\`new_value\``,
    [target.table, target.column],
  )
}
