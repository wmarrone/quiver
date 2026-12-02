import { orphanAbort } from './orphanPolicy.js'
import { quoteIdent, queryRows, type SqlConn } from '../schema-coverage/liveSchema.js'
import { BIN } from '../sql/valueMap.js'

/**
 * Both ends are case-sensitive (the `c` flag) and anchored with `\z`, which is the end of the
 * text. `$` would also match before a final newline, and the TypeScript pattern does not.
 */
const TRIGGER_SHAPE = "'^(visit|device):[0-9]+\\\\z'"

async function countOf(conn: SqlConn, sql: string, field: string): Promise<number> {
  const rows = await queryRows(conn, sql)
  const value = rows[0]?.[field]
  return typeof value === 'number' ? value : Number(value ?? 0)
}

/** The id after the colon, or NULL when it has a leading zero or is too large to be an id. */
function triggerId(columnSql: string): string {
  const digits = `SUBSTRING_INDEX(${columnSql}, ':', -1)`
  return `CASE WHEN CAST(CAST(${digits} AS UNSIGNED) AS CHAR CHARACTER SET utf8mb4) ${BIN} = ${digits} ${BIN} THEN CAST(${digits} AS UNSIGNED) END`
}

function triggerFrom(table: string, column: string): string {
  const c = `c.${quoteIdent(column)}`
  const id = triggerId(c)
  return `FROM ${quoteIdent(table)} AS c
    LEFT JOIN \`_sanitize_idmap\` AS mv ON mv.table_name = 'cdr_visit' AND LEFT(${c}, 1) = 'v' AND mv.old_id = ${id}
    LEFT JOIN \`_sanitize_idmap\` AS md ON md.table_name = 'cdr_patient_device' AND LEFT(${c}, 1) = 'd' AND md.old_id = ${id}`
}

/**
 * Rewrites `visit:<id>` and `device:<id>` through the id map in one statement. The caller has
 * already cleared or deleted keys whose id is not mapped. A key of another shape, or an id still
 * unmapped, stops the run, as the row-by-row code did.
 */
export async function remapTriggerKeys(
  conn: SqlConn,
  table: string,
  column: string,
): Promise<void> {
  const c = `c.${quoteIdent(column)}`
  const label = `${table}.${column}`
  const mismatched = await countOf(
    conn,
    `SELECT COUNT(*) AS mismatch_count FROM ${quoteIdent(table)} AS c
      WHERE ${c} IS NOT NULL AND NOT REGEXP_LIKE(${c}, ${TRIGGER_SHAPE}, 'c')`,
    'mismatch_count',
  )
  if (mismatched > 0) throw new Error(`trigger_key mismatch ${label}`)
  const dangling = await countOf(
    conn,
    `SELECT COUNT(*) AS dangling_count ${triggerFrom(table, column)}
      WHERE ${c} IS NOT NULL
        AND ((LEFT(${c}, 1) = 'v' AND mv.old_id IS NULL) OR (LEFT(${c}, 1) = 'd' AND md.old_id IS NULL))`,
    'dangling_count',
  )
  if (dangling > 0) orphanAbort(table, column, 1)
  await conn.query(
    `UPDATE ${quoteIdent(table)} AS c
      LEFT JOIN \`_sanitize_idmap\` AS mv ON mv.table_name = 'cdr_visit' AND LEFT(${c}, 1) = 'v' AND mv.old_id = ${triggerId(c)}
      LEFT JOIN \`_sanitize_idmap\` AS md ON md.table_name = 'cdr_patient_device' AND LEFT(${c}, 1) = 'd' AND md.old_id = ${triggerId(c)}
      SET ${c} = IF(LEFT(${c}, 1) = 'v', CONCAT('visit:', mv.new_id), CONCAT('device:', md.new_id))
      WHERE ${c} IS NOT NULL`,
  )
}
