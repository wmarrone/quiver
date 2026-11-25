import { classifyDob } from '../badValues/classify.js'
import { noteQuarantine } from '../badValues/currentLedger.js'
import type { MapEntry } from '../map/mapSchema.js'
import {
  columnOn,
  quoteIdent,
  type LiveSchema,
  type SqlConn,
} from '../schema-coverage/liveSchema.js'
import { inTransaction } from '../sql/paging.js'
import { eachPage, textOrNull, writeChanged, type PageCtx } from './columnPages.js'
import { capToAge90 } from './generalizeDob.js'
import { generalizeZip, ZIP3_POPULATION_FLOOR } from './generalizeZip.js'

/** Rows per INSERT into the ZIP3 helper table. */
export const ZIP3_BATCH = 5000

/** ZIP3 areas at or above the population floor. An area that is not here becomes '000'. */
export const ZIP3_SQL = `CREATE TABLE IF NOT EXISTS \`_sanitize_zip3\` (
  \`zip3\` CHAR(3) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL,
  PRIMARY KEY (\`zip3\`)
)`

const BIN = 'COLLATE utf8mb4_0900_bin'

/**
 * Rows `classifyDob` could call unreadable: a zero year, month or day, or a day the month does not
 * have. A superset. The caller classifies each one in code, so the TypeScript function decides.
 */
export function dobUnreadableSql(columnSql: string): string {
  return (
    `${columnSql} IS NOT NULL AND (YEAR(${columnSql}) < 100 OR MONTH(${columnSql}) = 0 ` +
    `OR DAYOFMONTH(${columnSql}) = 0 OR LAST_DAY(${columnSql}) IS NULL ` +
    `OR DAYOFMONTH(${columnSql}) > DAYOFMONTH(LAST_DAY(${columnSql})))`
  )
}

/** The first of the month, as a DATE expression. */
function firstOfMonthSql(columnSql: string): string {
  return `DATE_SUB(${columnSql}, INTERVAL DAYOFMONTH(${columnSql}) - 1 DAY)`
}

/**
 * Rows the SQL path can decide exactly. The ZIP holds only digits and hyphens, and the country is
 * empty or printable ASCII. Anything else goes through `generalizeZip`, because JavaScript's
 * `trim` and `toLowerCase` read non-ASCII text more widely than MySQL's `TRIM` and `LOWER`. The
 * `c` flag keeps the test case-sensitive, so no case folding can widen it.
 */
export function plainZipRowSql(postalSql: string, countrySql: string): string {
  return (
    `NOT REGEXP_LIKE(COALESCE(${postalSql}, ''), '[^0-9-]', 'c') AND ` +
    `NOT REGEXP_LIKE(COALESCE(${countrySql}, ''), '[^ -~]', 'c')`
  )
}

function requireType(
  schema: LiveSchema,
  entry: MapEntry & { column: string },
  allowed: readonly string[],
): void {
  const live = columnOn(schema, entry.table, entry.column)
  if (live === undefined || !allowed.includes(live.dataType)) {
    throw new Error(`${String(entry.generalize)} needs a ${allowed.join(' or ')} column`)
  }
}

/** Zero and partial dates become NULL here, one row at a time, so each is counted in quarantine. */
async function blankUnreadableDobs(
  conn: SqlConn,
  entry: MapEntry & { column: string },
  ctx: PageCtx,
): Promise<void> {
  const where = dobUnreadableSql(quoteIdent(entry.column))
  await eachPage(conn, { table: entry.table, column: entry.column, where }, ctx, async (page) => {
    const changed: { id: string; value: null }[] = []
    for (const row of page) {
      const reason = classifyDob(textOrNull(row.value))
      if (reason === null) continue
      noteQuarantine({
        table: entry.table,
        column: entry.column,
        reason,
        action: 'blanked_to_null',
        where: 'write',
        originalId: row.id,
      })
      changed.push({ id: row.id, value: null })
    }
    await writeChanged(conn, entry.table, entry.column, changed)
  })
}

async function generalizeDobSql(
  conn: SqlConn,
  schema: LiveSchema,
  entry: MapEntry & { column: string },
  asOf: string,
  ctx: PageCtx,
): Promise<void> {
  requireType(schema, entry, ['date'])
  await blankUnreadableDobs(conn, entry, ctx)
  const column = quoteIdent(entry.column)
  const first = firstOfMonthSql(column)
  // Every non-NULL value is now a real date. A completed age of 90 or more is capped, as in code.
  await conn.query(
    `UPDATE ${quoteIdent(entry.table)} SET ${column} = CASE
       WHEN TIMESTAMPDIFF(YEAR, ${first}, CAST(? AS DATE)) >= 90 THEN CAST(? AS DATE)
       ELSE ${first} END
      WHERE ${column} IS NOT NULL`,
    [asOf, capToAge90(asOf)],
  )
}

async function loadZip3Areas(conn: SqlConn, populations: Readonly<Record<string, number>>) {
  await conn.query(ZIP3_SQL)
  await conn.query('DELETE FROM `_sanitize_zip3`')
  const areas = Object.entries(populations)
    .filter(([, population]) => population >= ZIP3_POPULATION_FLOOR)
    .map(([zip3]) => zip3)
    .sort()
  await inTransaction(conn, async () => {
    for (let start = 0; start < areas.length; start += ZIP3_BATCH) {
      const slice = areas.slice(start, start + ZIP3_BATCH)
      await conn.query(
        `INSERT INTO \`_sanitize_zip3\` (\`zip3\`) VALUES ${slice.map(() => '(?)').join(', ')}`,
        slice,
      )
    }
  })
}

async function generalizeZipSql(
  conn: SqlConn,
  schema: LiveSchema,
  entry: MapEntry & { column: string },
  populations: Readonly<Record<string, number>>,
  ctx: PageCtx,
): Promise<void> {
  requireType(schema, entry, ['varchar', 'char'])
  await loadZip3Areas(conn, populations)
  const postal = quoteIdent(entry.column)
  const country = quoteIdent('country')
  const plain = plainZipRowSql(`c.${postal}`, `c.${country}`)
  const us = `(c.${country} IS NULL OR LOWER(TRIM(c.${country})) ${BIN} IN ('us', 'usa', 'united states'))`
  const shape = `REGEXP_LIKE(c.${postal}, '^[0-9]{5}([0-9]{4}|-[0-9]{4})?$', 'c')`
  // Plain rows first. The rows left for code never become plain, so no row is generalized twice.
  await conn.query(
    `UPDATE ${quoteIdent(entry.table)} AS c
      LEFT JOIN \`_sanitize_zip3\` AS z ON z.zip3 = LEFT(c.${postal}, 3) ${BIN}
      SET c.${postal} = CASE
        WHEN NOT ${us} THEN NULL
        WHEN ${shape} THEN IF(z.zip3 IS NULL, '000', LEFT(c.${postal}, 3))
        ELSE NULL END
      WHERE c.${postal} IS NOT NULL AND ${plain}`,
  )
  const rest = `NOT (${plainZipRowSql(postal, country)})`
  const spec = { table: entry.table, column: entry.column, extra: 'country', where: rest }
  await eachPage(conn, spec, ctx, async (page) => {
    const changed: { id: string; value: string | null }[] = []
    for (const row of page) {
      const current = textOrNull(row.value)
      const next = generalizeZip(current, textOrNull(row.extra), populations)
      if (next !== current) changed.push({ id: row.id, value: next })
    }
    await writeChanged(conn, entry.table, entry.column, changed)
  })
}

/** DOB and ZIP3 generalization. The TypeScript functions stay the oracle for every edge case. */
export async function generalizeColumn(
  conn: SqlConn,
  schema: LiveSchema,
  entry: MapEntry & { column: string },
  asOf: string,
  populations: Readonly<Record<string, number>>,
  ctx: PageCtx,
): Promise<void> {
  if (entry.generalize === 'dob_month_cap90') {
    await generalizeDobSql(conn, schema, entry, asOf, ctx)
  } else {
    await generalizeZipSql(conn, schema, entry, populations, ctx)
  }
}
