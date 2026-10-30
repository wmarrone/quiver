import { quoteIdent } from '../ident.js'
import type { MapEntry, MapFile } from '../map/mapSchema.js'
import { isSingleIdPrimaryKey, type LiveSchema } from '../schema-coverage/liveSchema.js'
import { asRow, cellText, type SqlConn } from '../sqlConn.js'
import type { FakeFormat } from '../transform/fakeFormats.js'
import { FAKE_FORMAT_REGEX } from '../transform/fakeFormats.js'
import { completedYears } from '../transform/generalizeDob.js'
import { ZIP3_BELOW_FLOOR, ZIP3_POPULATION_FLOOR } from '../transform/generalizeZip.js'
import { byteSampleColumns, innerKeepPaths, jsonExtractPath, parentColumn } from './byteSample.js'
import { SmokeFailure } from './smokeFailure.js'
import { assertGuards } from './guardSmoke.js'
import { assertPathActions } from './pathSmoke.js'

export function assertDobShape(value: string, asOf: string): void {
  if (!/^\d{4}-\d{2}-01$/.test(value)) throw new SmokeFailure('smoke fail date_of_birth count=1')
  const years = completedYears(value, asOf)
  if (years > 90) throw new SmokeFailure('smoke fail date_of_birth count=1')
  if (years === 90 && !value.endsWith('-01-01'))
    throw new SmokeFailure('smoke fail date_of_birth count=1')
}

export function assertStoredZip3(value: string | null, population: number | undefined): void {
  if (value == null) return
  if (/^\d{5}$/.test(value)) throw new SmokeFailure('smoke fail postal_code count=1')
  const under = population === undefined || population < ZIP3_POPULATION_FLOOR
  if (under && value !== ZIP3_BELOW_FLOOR) throw new SmokeFailure('smoke fail postal_code count=1')
}

export function assertFakeValue(format: FakeFormat, value: string): void {
  if (!FAKE_FORMAT_REGEX[format].test(value)) throw new SmokeFailure(`smoke fail ${format} count=1`)
}

export function assertRewrittenDomain(
  domain: string,
  providerType: string,
  jit: number,
  otp: number,
): void {
  if (
    !domain.endsWith('.example.com') ||
    providerType !== 'cognito_native' ||
    jit !== 0 ||
    otp !== 0
  ) {
    throw new SmokeFailure('smoke fail auth_domain.domain count=1')
  }
}

export interface SmokeImage {
  bytes: Record<string, string | null>
  paths: Record<string, string | null>
}

function fail(where: string): never {
  throw new SmokeFailure(`smoke fail ${where} count=1`)
}

function limitSql(sampleLimit: number | null): string {
  return sampleLimit == null ? '' : ` LIMIT ${sampleLimit}`
}

async function rowsOf(
  conn: SqlConn,
  sql: string,
  params?: readonly unknown[],
): Promise<Record<string, unknown>[]> {
  return (await conn.query(sql, params)).map((row) => asRow(row))
}

function cellKey(table: string, column: string, id: unknown): string {
  return `${table}\u0000${column}\u0000${String(id)}`
}

function extractParents(
  map: MapFile,
  includeTable: (table: string) => boolean,
): { table: string; column: string }[] {
  const sampled = new Set(
    byteSampleColumns(map, includeTable).map((item) => `${item.table}.${item.column}`),
  )
  const seen = new Set<string>()
  const out: { table: string; column: string }[] = []
  for (const entry of map.entries) {
    if (!entry.path || !includeTable(entry.table)) continue
    const column = parentColumn(entry.path)
    const key = `${entry.table}.${column}`
    if (sampled.has(key) || seen.has(key)) continue
    seen.add(key)
    out.push({ table: entry.table, column })
  }
  return out
}

async function readBytes(
  conn: SqlConn,
  map: MapFile,
  includeTable: (table: string) => boolean,
  sampleLimit: number | null,
  into: SmokeImage['bytes'],
): Promise<void> {
  for (const item of byteSampleColumns(map, includeTable)) {
    const sql = `SELECT \`id\` AS id, ${quoteIdent(item.column)} AS value FROM ${quoteIdent(item.table)} ORDER BY \`id\`${limitSql(sampleLimit)}`
    for (const row of await rowsOf(conn, sql))
      into[cellKey(item.table, item.column, row.id)] = cellText(row.value)
  }
}

async function readPaths(
  conn: SqlConn,
  map: MapFile,
  includeTable: (table: string) => boolean,
  sampleLimit: number | null,
  into: SmokeImage['paths'],
): Promise<void> {
  for (const parent of extractParents(map, includeTable)) {
    for (const entry of innerKeepPaths(map, parent.table, parent.column)) {
      const path = entry.path ?? ''
      const sql = `SELECT \`id\` AS id, JSON_EXTRACT(${quoteIdent(parent.column)}, ?) AS value FROM ${quoteIdent(parent.table)} ORDER BY \`id\`${limitSql(sampleLimit)}`
      for (const row of await rowsOf(conn, sql, [jsonExtractPath(path)])) {
        into[cellKey(parent.table, path, row.id)] = cellText(row.value)
      }
    }
  }
}

export async function captureSmokePreimage(
  conn: SqlConn,
  map: MapFile,
  schema: LiveSchema,
  sampleLimit: number | null,
): Promise<SmokeImage> {
  const includeTable = (table: string) => isSingleIdPrimaryKey(schema, table)
  const image: SmokeImage = { bytes: {}, paths: {} }
  await readBytes(conn, map, includeTable, sampleLimit, image.bytes)
  await readPaths(conn, map, includeTable, sampleLimit, image.paths)
  return image
}

async function mappedId(conn: SqlConn, table: string, id: string): Promise<unknown> {
  const rows = await rowsOf(
    conn,
    'SELECT new_id AS new_id FROM _sanitize_idmap WHERE table_name = ? AND old_id = ?',
    [table, id],
  )
  return rows[0]?.new_id ?? id
}

async function assertBytes(conn: SqlConn, image: SmokeImage): Promise<void> {
  for (const [key, before] of Object.entries(image.bytes)) {
    const [table, column, id] = key.split('\u0000')
    const current = await mappedId(conn, table ?? '', id)
    const rows = await rowsOf(
      conn,
      `SELECT ${quoteIdent(column ?? '')} AS value FROM ${quoteIdent(table ?? '')} WHERE \`id\` = ?`,
      [current],
    )
    if (cellText(rows[0]?.value) !== before) fail(`${table}.${column}`)
  }
}

async function assertPaths(conn: SqlConn, image: SmokeImage): Promise<void> {
  for (const [key, before] of Object.entries(image.paths)) {
    const [table, path, id] = key.split('\u0000')
    const column = parentColumn(path ?? '')
    const current = await mappedId(conn, table ?? '', id)
    const rows = await rowsOf(
      conn,
      `SELECT JSON_EXTRACT(${quoteIdent(column)}, ?) AS value FROM ${quoteIdent(table ?? '')} WHERE \`id\` = ?`,
      [jsonExtractPath(path ?? ''), current],
    )
    if (cellText(rows[0]?.value) !== before) fail(`${table}.${path}`)
  }
}

async function assertDobs(
  conn: SqlConn,
  entries: readonly MapEntry[],
  asOf: string,
): Promise<void> {
  for (const entry of entries) {
    if (entry.generalize !== 'dob_month_cap90' || !entry.column) continue
    const rows = await rowsOf(
      conn,
      `SELECT ${quoteIdent(entry.column)} AS value FROM ${quoteIdent(entry.table)} WHERE ${quoteIdent(entry.column)} IS NOT NULL`,
    )
    for (const row of rows) {
      const value = cellText(row.value)
      if (value) assertDobShape(value, asOf.slice(0, 10))
    }
  }
}

async function assertZips(
  conn: SqlConn,
  entries: readonly MapEntry[],
  populations: Record<string, number>,
): Promise<void> {
  for (const entry of entries) {
    if (entry.generalize !== 'zip3_min_pop' || !entry.column) continue
    const rows = await rowsOf(
      conn,
      `SELECT ${quoteIdent(entry.column)} AS value FROM ${quoteIdent(entry.table)} WHERE ${quoteIdent(entry.column)} IS NOT NULL`,
    )
    for (const row of rows) {
      const value = cellText(row.value)
      assertStoredZip3(value, value ? populations[value] : undefined)
    }
  }
}

async function assertFakes(conn: SqlConn, entries: readonly MapEntry[]): Promise<void> {
  for (const entry of entries) {
    if (entry.action !== 'scrub_fake' || !entry.column || !entry.fake_format) continue
    const rows = await rowsOf(
      conn,
      `SELECT ${quoteIdent(entry.column)} AS value FROM ${quoteIdent(entry.table)} WHERE ${quoteIdent(entry.column)} IS NOT NULL AND CHAR_LENGTH(${quoteIdent(entry.column)}) > 0`,
    )
    for (const row of rows) {
      const value = cellText(row.value)
      if (value) assertFakeValue(entry.fake_format, value)
    }
  }
}

async function assertDomains(conn: SqlConn, entries: readonly MapEntry[]): Promise<void> {
  if (!entries.some((entry) => entry.rewrite === 'auth_domain_impersonation')) return
  const rows = await rowsOf(
    conn,
    `SELECT d.domain AS domain, d.provider_type AS provider_type, d.allow_jit_provisioning AS jit, d.email_otp_login_enabled AS otp
     FROM auth_domain d INNER JOIN org o ON o.id = d.org_id WHERE o.type <> 0`,
  )
  for (const row of rows) {
    assertRewrittenDomain(
      String(row.domain),
      String(row.provider_type),
      Number(row.jit),
      Number(row.otp),
    )
  }
}

async function assertAuto(conn: SqlConn, entries: readonly MapEntry[]): Promise<void> {
  const tables = [
    ...new Set(
      entries
        .filter((entry) => entry.column === 'id' && entry.action === 'structural_remap')
        .map((entry) => entry.table),
    ),
  ]
  if (tables.length === 0) return
  await conn.query('SET SESSION information_schema_stats_expiry = 0')
  for (const table of tables) {
    const info = await rowsOf(
      conn,
      'SELECT AUTO_INCREMENT AS n FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
      [table],
    )
    // A table whose id is not AUTO_INCREMENT (a one-row latch) has no counter to line up.
    if (info[0]?.n === null || info[0]?.n === undefined) continue
    const max = await rowsOf(conn, `SELECT MAX(\`id\`) AS n FROM ${quoteIdent(table)}`)
    if (Number(info[0]?.n) !== Number(max[0]?.n) + 1) fail(`${table}.AUTO_INCREMENT`)
  }
}

export async function assertSmokeRules(input: {
  conn: SqlConn
  map: MapFile
  asOf: string
  populations: Record<string, number>
  preimage: SmokeImage
  sampleLimit: number | null
}): Promise<void> {
  await assertBytes(input.conn, input.preimage)
  await assertPaths(input.conn, input.preimage)
  await assertDobs(input.conn, input.map.entries, input.asOf)
  await assertZips(input.conn, input.map.entries, input.populations)
  await assertFakes(input.conn, input.map.entries)
  await assertPathActions(input.conn, input.map.entries)
  await assertDomains(input.conn, input.map.entries)
  await assertAuto(input.conn, input.map.entries)
  await assertGuards(input.conn, input.map.entries)
  if (input.sampleLimit !== null && input.sampleLimit < 0) throw new Error('sample limit')
}
