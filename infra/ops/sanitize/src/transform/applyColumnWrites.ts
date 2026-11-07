import type { MapEntry } from '../map/mapSchema.js'
import {
  columnOn,
  idText,
  queryRows,
  quoteIdent,
  type LiveSchema,
  type SqlConn,
} from '../schema-coverage/liveSchema.js'
import { jsonColumnText, parseJsonCell } from '../schema-coverage/jsonPathWalk.js'
import { logInfo } from '../log.js'
import { updateColumnPage } from '../sql/batchUpdate.js'
import { assertWatermark } from '../sql/watermark.js'
import { classifyDatetime, classifyDob, dateText } from '../badValues/classify.js'
import { noteQuarantine } from '../badValues/currentLedger.js'
import { generalizeDob } from './generalizeDob.js'
import { generalizeZip } from './generalizeZip.js'
import { replaceRareValue } from './guardFrequency.js'
import { guardLeaf } from './guardLeaf.js'
import type { Digest, FakeFormat } from './fakeFormats.js'
import {
  lookupEmailOrgDomain,
  rewriteAuthDomainRows,
  type EmailDomainRow,
} from './rewriteAuthDomain.js'
import { updateScrubbedValues } from './scrubFake.js'
import { assignWithCollisions, columnConflicts, scopeKey, uniqueScope } from './scrubUnique.js'
import { loadZip3Population } from './zip3Table.js'

const PAGE = 5000

function pageStep(
  page: readonly { id: string }[],
  pageSize = PAGE,
): { id: string; done: boolean } | undefined {
  const last = page[page.length - 1]
  if (last === undefined) return undefined
  return { id: last.id, done: page.length < pageSize }
}

interface PageRow {
  id: string
  value: unknown
  extra: unknown
  scopeValues: unknown[]
}

export interface ApplyColumnWritesOptions {
  digest?: Digest
  pageSize?: number
}

const JSON_DOCUMENT_GUARDS = new Set([
  'errors_summary_counts',
  'open_map_scalars_or_short_codes',
  'vcp_monthly_override_map',
  'option_weights_number_map',
  'subscales_number_map',
  'plain_path_segments',
])

async function readPage(
  conn: SqlConn,
  table: string,
  column: string,
  extra: string | undefined,
  afterId: string,
  pageSize = PAGE,
  companions: readonly string[] = [],
  jsonText = false,
): Promise<PageRow[]> {
  const extraSql = extra === undefined ? '' : `, ${quoteIdent(extra)} AS extra`
  const scopeSql = companions.map((name) => `, ${quoteIdent(name)} AS ${quoteIdent(name)}`).join('')
  const valueSql = jsonText ? jsonColumnText(quoteIdent(column)) : quoteIdent(column)
  const rows = await queryRows(
    conn,
    `SELECT \`id\` AS id, ${valueSql} AS value${extraSql}${scopeSql} FROM ${quoteIdent(table)}
      WHERE \`id\` > ? ORDER BY \`id\` LIMIT ${pageSize}`,
    [afterId],
  )
  return rows.map((row) => ({
    id: idText(row.id),
    value: row.value,
    extra: row.extra,
    scopeValues: companions.map((name) => row[name]),
  }))
}

function sameText(current: unknown, next: unknown): boolean {
  const left = textOrNull(current)
  if (next == null) return left == null
  return left === String(next)
}

async function writeChanged(
  conn: SqlConn,
  table: string,
  column: string,
  rows: readonly { id: string; value: unknown }[],
): Promise<void> {
  await updateColumnPage(
    async (sql, params) => {
      await conn.query(sql, [...params])
    },
    table,
    column,
    'id',
    rows,
  )
}

function textOrNull(value: unknown): string | null {
  if (value == null) return null
  if (value instanceof Date) return dateText(value)
  return String(value)
}

async function applyRewrite(conn: SqlConn, pepper: string): Promise<void> {
  const rows = await queryRows(
    conn,
    `SELECT a.id AS id, a.domain AS domain, o.type AS org_type
      FROM auth_domain a JOIN org o ON o.id = a.org_id`,
  )
  const rewritten = rewriteAuthDomainRows(
    pepper,
    rows.map((row) => ({
      id: idText(row.id),
      orgType: Number(row.org_type),
      domain: String(row.domain),
      providerType: '',
      allowJitProvisioning: 0,
      emailOtpLoginEnabled: 0,
    })),
  )
  for (const row of rewritten) {
    await conn.query(
      `UPDATE auth_domain SET domain = ?, provider_type = ?, allow_jit_provisioning = 0, email_otp_login_enabled = 0
        WHERE id = ?`,
      [row.domain, row.providerType, row.id],
    )
  }
}

async function loadEmailDomains(conn: SqlConn): Promise<Map<string, EmailDomainRow[]>> {
  const domains = await queryRows(
    conn,
    'SELECT org_id AS org_id, domain AS domain, deactivated_at AS deactivated_at FROM auth_domain',
  )
  const byOrg = new Map<string, EmailDomainRow[]>()
  for (const row of domains) {
    const orgId = idText(row.org_id)
    const list = byOrg.get(orgId) ?? []
    list.push({
      domain: String(row.domain),
      deactivatedAt: row.deactivated_at as Date | string | null,
    })
    byOrg.set(orgId, list)
  }
  return byOrg
}

function scopeSelect(companions: readonly string[]): string {
  return companions
    .filter((name) => name !== 'id' && name !== 'email' && name !== 'org_id')
    .map((name) => `, u.${quoteIdent(name)} AS ${quoteIdent(name)}`)
    .join('')
}

async function scrubColumn(
  conn: SqlConn,
  schema: LiveSchema,
  entry: MapEntry & { column: string; fake_format: FakeFormat },
  pepper: string,
  maxLength: number | null,
  digest: Digest | undefined,
  pageSize: number,
): Promise<void> {
  const scope = uniqueScope(schema, entry.table, entry.column)
  const existingByScope = new Map<string, Set<string>>()
  let after = '0'
  for (;;) {
    const page = await readPage(
      conn,
      entry.table,
      entry.column,
      undefined,
      after,
      pageSize,
      scope.companions,
    )
    const rows = page.map((row) => ({
      id: row.id,
      value: textOrNull(row.value),
      scopeKey: scopeKey(row.scopeValues),
    }))
    const assigned = await assignWithCollisions(
      {
        pepper,
        table: entry.table,
        column: entry.column,
        format: entry.fake_format,
        maxLength,
        unique: scope.unique,
        rows,
        existingByScope,
        digest,
      },
      (chosen) => columnConflicts(conn, entry.table, entry.column, scope.companions, chosen),
    )
    const changed = rows
      .filter((row) => !sameText(row.value, assigned.get(row.id) ?? null))
      .map((row) => ({ id: row.id, value: assigned.get(row.id) ?? null }))
    await updateScrubbedValues(
      async (sql, params) => {
        await conn.query(sql, [...params])
      },
      entry.table,
      entry.column,
      'id',
      changed,
    )
    const step = pageStep(page, pageSize)
    if (step === undefined || step.done) return
    after = step.id
  }
}

async function scrubOrgEmail(
  conn: SqlConn,
  schema: LiveSchema,
  pepper: string,
  maxLength: number | null,
  digest: Digest | undefined,
  pageSize: number,
): Promise<void> {
  const byOrg = await loadEmailDomains(conn)
  const scope = uniqueScope(schema, 'user', 'email')
  const existingByScope = new Map<string, Set<string>>()
  let after = '0'
  for (;;) {
    const users = await queryRows(
      conn,
      `SELECT u.id AS id, u.email AS email, u.org_id AS org_id, o.type AS org_type${scopeSelect(scope.companions)}
        FROM ${quoteIdent('user')} u JOIN ${quoteIdent('org')} o ON o.id = u.org_id
        WHERE u.id > ? ORDER BY u.id LIMIT ${pageSize}`,
      [after],
    )
    const rows = users.map((row) => ({
      id: idText(row.id),
      value: textOrNull(row.email),
      scopeKey: scopeKey(scope.companions.map((name) => row[name])),
      emailDomain: lookupEmailOrgDomain(Number(row.org_type), byOrg.get(idText(row.org_id)) ?? []),
    }))
    const assigned = await assignWithCollisions(
      {
        pepper,
        table: 'user',
        column: 'email',
        format: 'email_org_domain',
        maxLength,
        unique: scope.unique,
        rows,
        existingByScope,
        digest,
      },
      (chosen) => columnConflicts(conn, 'user', 'email', scope.companions, chosen),
    )
    const changed = rows
      .filter((row) => !sameText(row.value, assigned.get(row.id) ?? null))
      .map((row) => ({ id: row.id, value: assigned.get(row.id) ?? null }))
    await writeChanged(conn, 'user', 'email', changed)
    const last = users[users.length - 1]
    if (last === undefined || users.length < pageSize) return
    after = idText(last.id)
  }
}

async function generalizeColumn(
  conn: SqlConn,
  entry: MapEntry & { column: string },
  asOf: string,
  populations: Record<string, number>,
): Promise<void> {
  let after = '0'
  for (;;) {
    const extra = entry.generalize === 'zip3_min_pop' ? 'country' : undefined
    const page = await readPage(conn, entry.table, entry.column, extra, after)
    const changed: { id: string; value: string | null }[] = []
    for (const row of page) {
      const current = textOrNull(row.value)
      if (entry.generalize === 'dob_month_cap90' && current !== null) {
        const reason = classifyDob(current)
        if (reason !== null) {
          noteQuarantine({
            table: entry.table,
            column: entry.column,
            reason,
            action: 'blanked_to_null',
            where: 'write',
            originalId: row.id,
          })
        }
      }
      const next =
        entry.generalize === 'dob_month_cap90'
          ? generalizeDob(current, asOf)
          : generalizeZip(current, textOrNull(row.extra), populations)
      if (next !== current) changed.push({ id: row.id, value: next })
    }
    await writeChanged(conn, entry.table, entry.column, changed)
    const step = pageStep(page)
    if (step === undefined || step.done) return
    after = step.id
  }
}

function guardValue(guard: string, value: unknown): unknown {
  return guardLeaf(guard, value, null)
}

async function countValues(
  conn: SqlConn,
  table: string,
  column: string,
): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  let after = '0'
  for (;;) {
    const page = await readPage(conn, table, column, undefined, after)
    for (const row of page) {
      const text = textOrNull(row.value)
      if (text == null) continue
      counts.set(text, (counts.get(text) ?? 0) + 1)
    }
    const step = pageStep(page)
    if (step === undefined || step.done) return counts
    after = step.id
  }
}

async function guardMinCount(
  conn: SqlConn,
  entry: MapEntry & { column: string },
  pepper: string,
  maxLength: number | null,
): Promise<void> {
  const counts = await countValues(conn, entry.table, entry.column)
  let after = '0'
  for (;;) {
    const page = await readPage(conn, entry.table, entry.column, undefined, after)
    const changed: { id: string; value: string | null }[] = []
    for (const row of page) {
      const current = textOrNull(row.value)
      const next = replaceRareValue(current, counts, {
        pepper,
        table: entry.table,
        column: entry.column,
        maxLength,
        unique: false,
      })
      if (next !== current) changed.push({ id: row.id, value: next })
    }
    await writeChanged(conn, entry.table, entry.column, changed)
    const step = pageStep(page)
    if (step === undefined || step.done) return
    after = step.id
  }
}

function storedGuard(guard: string, value: unknown): unknown {
  const next = guardValue(guard, value)
  return next !== null && typeof next === 'object' ? JSON.stringify(next) : next
}

async function guardColumn(
  conn: SqlConn,
  entry: MapEntry & { column: string; guard: string },
  pepper: string,
  maxLength: number | null,
): Promise<void> {
  if (entry.guard === 'min_count_5_or_fake') {
    await guardMinCount(conn, entry, pepper, maxLength)
    return
  }
  let after = '0'
  const guard = entry.guard
  const asJson = JSON_DOCUMENT_GUARDS.has(guard)
  for (;;) {
    const page = await readPage(conn, entry.table, entry.column, undefined, after, PAGE, [], asJson)
    const changed = page
      .map((row) => {
        const value = asJson ? parseJsonCell(row.value, entry.table, entry.column) : row.value
        return { id: row.id, value: storedGuard(guard, value), current: value }
      })
      .filter((row) => !sameText(row.current, row.value))
      .map((row) => ({ id: row.id, value: row.value }))
    await writeChanged(conn, entry.table, entry.column, changed)
    const step = pageStep(page)
    if (step === undefined || step.done) return
    after = step.id
  }
}

async function blankUnreadableDatetimes(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
): Promise<void> {
  for (const entry of entries) {
    if (entry.column === undefined || entry.action === 'keep' || entry.action === 'delete_rows')
      continue
    const live = schema.columns.find(
      (column) => column.table === entry.table && column.column === entry.column,
    )
    if (live?.dataType !== 'datetime' && live?.dataType !== 'timestamp') continue
    let after = '0'
    for (;;) {
      const page = await readPage(conn, entry.table, entry.column, undefined, after)
      const changed: { id: string; value: null }[] = []
      for (const row of page) {
        if (classifyDatetime(row.value) === null) continue
        noteQuarantine({
          table: entry.table,
          column: entry.column,
          reason: 'datetime_unreadable',
          action: 'blanked_to_null',
          where: 'write',
          originalId: row.id,
        })
        changed.push({ id: row.id, value: null })
      }
      await writeChanged(conn, entry.table, entry.column, changed)
      const step = pageStep(page)
      if (step === undefined || step.done) break
      after = step.id
    }
  }
}

export async function applyColumnWrites(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
  pepper: string,
  asOf: Date,
  runId: string,
  options?: ApplyColumnWritesOptions,
): Promise<void> {
  await assertWatermark(conn, runId)
  await blankUnreadableDatetimes(conn, schema, entries)
  const asOfDate = asOf.toISOString().slice(0, 10)
  const populations = loadZip3Population().table
  const pageSize = options?.pageSize ?? PAGE
  const digest = options?.digest
  const scrubStarted = Date.now()
  if (
    entries.some(
      (entry) => entry.rewrite === 'auth_domain_impersonation' && entry.column === 'domain',
    )
  ) {
    await applyRewrite(conn, pepper)
  }
  for (const entry of entries) {
    if (
      entry.column === undefined ||
      entry.action !== 'scrub_fake' ||
      entry.fake_format === undefined
    )
      continue
    const length = columnOn(schema, entry.table, entry.column)?.characterMaximumLength ?? null
    const format = entry.fake_format
    if (format === 'email_org_domain')
      await scrubOrgEmail(conn, schema, pepper, length, digest, pageSize)
    else
      await scrubColumn(
        conn,
        schema,
        { ...entry, column: entry.column, fake_format: format },
        pepper,
        length,
        digest,
        pageSize,
      )
  }
  const scrubMs = Date.now() - scrubStarted
  const generalizeStarted = Date.now()
  for (const entry of entries) {
    if (entry.column === undefined || entry.generalize === undefined) continue
    await generalizeColumn(conn, { ...entry, column: entry.column }, asOfDate, populations)
  }
  const generalizeMs = Date.now() - generalizeStarted
  const guardStarted = Date.now()
  for (const entry of entries) {
    if (entry.column === undefined || entry.guard === undefined) continue
    const length = columnOn(schema, entry.table, entry.column)?.characterMaximumLength ?? null
    await guardColumn(conn, { ...entry, column: entry.column, guard: entry.guard }, pepper, length)
  }
  logInfo('column writes', { scrubMs, generalizeMs, guardMs: Date.now() - guardStarted })
}
