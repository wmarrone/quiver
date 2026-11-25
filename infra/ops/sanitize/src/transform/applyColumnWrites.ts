import type { MapEntry } from '../map/mapSchema.js'
import {
  columnOn,
  idText,
  queryRows,
  quoteIdent,
  type LiveSchema,
  type SqlConn,
} from '../schema-coverage/liveSchema.js'
import { logInfo } from '../log.js'
import { emitProgress, type RunProgress } from '../measure/progress.js'
import { inTransaction } from '../sql/paging.js'
import { assertWatermark } from '../sql/watermark.js'
import { classifyDatetime } from '../badValues/classify.js'
import { unreadableDatetimeSql } from '../badValues/datetimePrecheck.js'
import { noteQuarantine } from '../badValues/currentLedger.js'
import type { Digest, FakeFormat } from './fakeFormats.js'
import {
  lookupEmailOrgDomain,
  rewriteAuthDomainRows,
  type EmailDomainRow,
} from './rewriteAuthDomain.js'
import { updateScrubbedValues } from './scrubFake.js'
import { assignWithCollisions, columnConflicts, scopeKey, uniqueScope } from './scrubUnique.js'
import { loadZip3Population } from './zip3Table.js'
import { guardColumn } from './columnGuards.js'
import { generalizeColumn } from './generalizeSql.js'
import { eachPage, sameText, textOrNull, writeChanged, type PageCtx } from './columnPages.js'

const PAGE = 5000

export interface ApplyColumnWritesOptions {
  digest?: Digest
  pageSize?: number
  progress?: RunProgress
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
  // One row per auth domain, a handful in all. A batch writer would add code for no saving.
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
  ctx: PageCtx,
): Promise<void> {
  const scope = uniqueScope(schema, entry.table, entry.column)
  const existingByScope = new Map<string, Set<string>>()
  await eachPage(
    conn,
    { table: entry.table, column: entry.column, companions: scope.companions },
    ctx,
    async (page) => {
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
    },
  )
}

function emailRows(
  users: readonly Record<string, unknown>[],
  companions: readonly string[],
  byOrg: ReadonlyMap<string, EmailDomainRow[]>,
) {
  return users.map((row) => ({
    id: idText(row.id),
    value: textOrNull(row.email),
    scopeKey: scopeKey(companions.map((name) => row[name])),
    emailDomain: lookupEmailOrgDomain(Number(row.org_type), byOrg.get(idText(row.org_id)) ?? []),
  }))
}

/** The join pages by hand, so it reports progress the way forEachPage does. */
function noteEmailProgress(ctx: PageCtx, done: number, rowsTotal: number, started: number): void {
  const rate = Math.round((done / Math.max(1, Date.now() - started)) * 1000)
  const fields = {
    phase: 'column_writes' as const,
    table: 'user',
    rows_done: done,
    rows_total: rowsTotal,
  }
  if (ctx.progress !== undefined) ctx.progress.current = { ...fields, rows_per_s: rate }
  emitProgress('phase.progress', { ...fields, column: 'email', rows_per_s: rate })
}

async function scrubOrgEmail(
  conn: SqlConn,
  schema: LiveSchema,
  pepper: string,
  maxLength: number | null,
  digest: Digest | undefined,
  ctx: PageCtx,
): Promise<void> {
  const byOrg = await loadEmailDomains(conn)
  const scope = uniqueScope(schema, 'user', 'email')
  const existingByScope = new Map<string, Set<string>>()
  const pageSize = ctx.pageSize
  const [counted] = await conn.query('SELECT COUNT(*) AS n FROM `user`')
  const rowsTotal = Number((counted as { n?: unknown }[])[0]?.n ?? 0)
  const started = Date.now()
  let done = 0
  let after = '0'
  for (;;) {
    const users = await queryRows(
      conn,
      `SELECT u.id AS id, u.email AS email, u.org_id AS org_id, o.type AS org_type${scopeSelect(scope.companions)}
        FROM ${quoteIdent('user')} u JOIN ${quoteIdent('org')} o ON o.id = u.org_id
        WHERE u.id > ? ORDER BY u.id LIMIT ${pageSize}`,
      [after],
    )
    const rows = emailRows(users, scope.companions, byOrg)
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
    await inTransaction(conn, () => writeChanged(conn, 'user', 'email', changed))
    done += users.length
    noteEmailProgress(ctx, done, rowsTotal, started)
    const last = users[users.length - 1]
    if (last === undefined || users.length < pageSize) break
    after = idText(last.id)
  }
  if (done !== rowsTotal) throw new Error('page count mismatch user')
}

async function blankUnreadableDatetimes(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
  ctx: PageCtx,
): Promise<void> {
  for (const entry of entries) {
    if (entry.column === undefined || entry.action === 'keep' || entry.action === 'delete_rows')
      continue
    const live = schema.columns.find(
      (column) => column.table === entry.table && column.column === entry.column,
    )
    if (live?.dataType !== 'datetime' && live?.dataType !== 'timestamp') continue
    const column = entry.column
    // Only rows the predicate selects are read. It is a superset of classifyDatetime's verdict,
    // and the classifier still decides each of them.
    const where = unreadableDatetimeSql(quoteIdent(column))
    await eachPage(conn, { table: entry.table, column, where }, ctx, async (page) => {
      const changed: { id: string; value: null }[] = []
      for (const row of page) {
        if (classifyDatetime(row.value) === null) continue
        noteQuarantine({
          table: entry.table,
          column,
          reason: 'datetime_unreadable',
          action: 'blanked_to_null',
          where: 'write',
          originalId: row.id,
        })
        changed.push({ id: row.id, value: null })
      }
      await writeChanged(conn, entry.table, column, changed)
    })
  }
}

async function scrubEntries(
  conn: SqlConn,
  schema: LiveSchema,
  entries: readonly MapEntry[],
  pepper: string,
  digest: Digest | undefined,
  ctx: PageCtx,
): Promise<void> {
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
      await scrubOrgEmail(conn, schema, pepper, length, digest, ctx)
    else
      await scrubColumn(
        conn,
        schema,
        { ...entry, column: entry.column, fake_format: format },
        pepper,
        length,
        digest,
        ctx,
      )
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
  const ctx: PageCtx = {
    pageSize: options?.pageSize ?? PAGE,
    progress: options?.progress,
  }
  await blankUnreadableDatetimes(conn, schema, entries, ctx)
  const asOfDate = asOf.toISOString().slice(0, 10)
  const populations = loadZip3Population().table
  const scrubStarted = Date.now()
  if (
    entries.some(
      (entry) => entry.rewrite === 'auth_domain_impersonation' && entry.column === 'domain',
    )
  ) {
    await applyRewrite(conn, pepper)
  }
  await scrubEntries(conn, schema, entries, pepper, options?.digest, ctx)
  const scrubMs = Date.now() - scrubStarted
  const generalizeStarted = Date.now()
  for (const entry of entries) {
    if (entry.column === undefined || entry.generalize === undefined) continue
    await generalizeColumn(
      conn,
      schema,
      { ...entry, column: entry.column },
      asOfDate,
      populations,
      ctx,
    )
  }
  const generalizeMs = Date.now() - generalizeStarted
  const guardStarted = Date.now()
  for (const entry of entries) {
    if (entry.column === undefined || entry.guard === undefined) continue
    const length = columnOn(schema, entry.table, entry.column)?.characterMaximumLength ?? null
    await guardColumn(
      conn,
      { ...entry, column: entry.column, guard: entry.guard },
      pepper,
      length,
      ctx,
    )
  }
  logInfo('column writes', { scrubMs, generalizeMs, guardMs: Date.now() - guardStarted })
}
