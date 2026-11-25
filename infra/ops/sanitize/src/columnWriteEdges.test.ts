import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { runWithLedger } from './badValues/currentLedger.js'
import { QuarantineLedger } from './badValues/ledger.js'
import type { LiveSchema, SqlConn } from './schema-coverage/liveSchema.js'
import type { MapEntry } from './map/mapSchema.js'
import { applyColumnWrites } from './transform/applyColumnWrites.js'
import type { Digest } from './transform/fakeFormats.js'
import { isCount, isTransactionStatement } from './testSetup/pagedSql.js'

/** The table a paged COUNT is asked about. */
function countedTable(sql: string): string {
  return /FROM `([^`]+)`/.exec(sql)?.[1] ?? ''
}

const notes = 'A fixture note long enough for the map schema.'
function row(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'operational_metadata', identifies: 'none', notes, ...partial }
}

function col(table: string, column: string, length: number | null): LiveSchema['columns'][number] {
  return {
    table,
    column,
    dataType: 'varchar',
    columnType: 'varchar',
    characterMaximumLength: length,
    extra: '',
    nullable: true,
    columnKey: '',
  }
}

const schema: LiveSchema = {
  columns: [
    col('person', 'phone', 20),
    col('user', 'email', null),
    { ...col('patient', 'date_of_birth', null), dataType: 'date', columnType: 'date' },
    col('patient', 'postal_code', 16),
    col('note', 'body', null),
    col('label', 'name', 32),
    col('doc', 'data', null),
  ],
  indexes: [],
  foreignKeys: [],
  triggers: [],
}

/** Rows `page` returns for the first page of each table. */
const PAGE_ROWS: Record<string, number> = {
  person: 1,
  user: 1,
  patient: 1,
  label: 2,
  note: 1,
  doc: 2,
}

function page(sql: string, params: unknown[] | undefined): Record<string, unknown>[] {
  if (sql.includes('_sanitize_clone_watermark')) return [{ run_id: '20261028-abcd1234' }]
  if (sql.includes('auth_domain a JOIN org'))
    return [{ id: '2', domain: 'clinic.example.org', org_type: 1 }]
  if (sql.includes('FROM auth_domain'))
    return [{ org_id: '2', domain: 'clinic.example.org', deactivated_at: null }]
  if (sql.includes('FROM `user` u')) {
    if (params?.[0] !== '0') return []
    return [{ id: '3', email: null, org_id: '9', org_type: 1 }]
  }
  if (!sql.includes('WHERE `id` >')) return [{ id: '4', value: 'rare' }]
  if (params?.[0] !== '0') return []
  if (sql.includes('date_of_birth')) return [{ id: '6', value: new Date('1936-06-01T00:00:00Z') }]
  if (sql.includes('postal_code')) return [{ id: '7', value: '43215', extra: 'US' }]
  if (sql.includes('phone')) return [{ id: '5', value: '555-0100' }]
  if (sql.includes('`name`')) {
    if (params?.[0] !== '0') return []
    return [
      { id: '4', value: 'rare' },
      { id: '5', value: null },
    ]
  }
  if (sql.includes('`body`')) return [{ id: '8', value: 'hello' }]
  if (sql.includes('`data`'))
    return [
      { id: '9', value: { ears: [] } },
      { id: '10', value: '{"a":1}' },
    ]
  if (sql.includes('`empty`')) return []
  return []
}

describe('applyColumnWrites edges', () => {
  it('rewrites, scrubs, generalizes, and guards one page', async () => {
    const sql: string[] = []
    const updates: unknown[][] = []
    const inserts: unknown[][] = []
    const conn: SqlConn = {
      query: async (statement, params) => {
        sql.push(statement)
        if (isTransactionStatement(statement)) return [[], []]
        if (isCount(statement)) return [[{ n: PAGE_ROWS[countedTable(statement)] ?? 0 }], []]
        if (statement.includes('UPDATE `label`')) updates.push([...(params ?? [])])
        if (statement.includes('INSERT INTO `_sanitize_valuemap`'))
          inserts.push([...(params ?? [])])
        // The server counts. The rare values come back as one result, not row by row.
        if (statement.includes('GROUP BY')) return [[{ value: 'rare one' }, { value: '' }], []]
        return [page(statement, params), []]
      },
    }
    await applyColumnWrites(
      conn,
      schema,
      [
        row({
          table: 'auth_domain',
          column: 'domain',
          action: 'keep',
          rewrite: 'auth_domain_impersonation',
        }),
        row({ table: 'person', column: 'phone', action: 'scrub_fake', fake_format: 'phone' }),
        row({
          table: 'user',
          column: 'email',
          action: 'scrub_fake',
          fake_format: 'email_org_domain',
        }),
        row({
          table: 'patient',
          column: 'date_of_birth',
          action: 'keep',
          generalize: 'dob_month_cap90',
        }),
        row({
          table: 'patient',
          column: 'postal_code',
          action: 'keep',
          generalize: 'zip3_min_pop',
        }),
        row({ table: 'label', column: 'name', action: 'keep', guard: 'min_count_5_or_fake' }),
        row({ table: 'note', column: 'body', action: 'keep', guard: 'redact_error_line_200' }),
        row({ table: 'doc', column: 'data', action: 'keep', guard: 'errors_summary_counts' }),
        row({
          table: 'doc',
          column: 'data',
          action: 'keep',
          guard: 'open_map_scalars_or_short_codes',
        }),
        row({ table: 'doc', column: 'data', action: 'keep', guard: 'vcp_monthly_override_map' }),
        row({ table: 'doc', column: 'data', action: 'keep', guard: 'option_weights_number_map' }),
        row({ table: 'doc', column: 'data', action: 'keep', guard: 'subscales_number_map' }),
        row({ table: 'doc', column: 'data', action: 'keep', guard: 'plain_path_segments' }),
        row({ table: 'misc', column: 'empty', action: 'keep', guard: 'redact_error_line_200' }),
      ],
      'pepper-fixture-value',
      new Date('2026-10-28T12:00:00Z'),
      '20261028-abcd1234',
    )
    expect(sql.some((statement) => statement.includes('UPDATE auth_domain'))).toBe(true)
    expect(sql.some((statement) => statement.includes('UPDATE `person`'))).toBe(true)
    // Date of birth and ZIP3 are set statements, not row-by-row rewrites. Code only gets the rest.
    const update = (needle: string): string | undefined =>
      sql.find(
        (statement) => statement.startsWith('UPDATE `patient`') && statement.includes(needle),
      )
    expect(update('TIMESTAMPDIFF(YEAR')).toBeDefined()
    expect(update('`_sanitize_zip3`')).toContain("'us', 'usa', 'united states'")
    expect(update('`_sanitize_zip3`')).toContain('utf8mb4_0900_bin')
    // One join applies every fake. The guard no longer reads or writes the column row by row.
    expect(updates).toEqual([['label', 'name']])
    expect(inserts).toHaveLength(1)
    // 4 columns per pair: table, column, old value, fake. '' is a value and is faked.
    expect(inserts[0]).toHaveLength(8)
    expect(inserts[0]?.slice(0, 3)).toEqual(['label', 'name', 'rare one'])
    expect(inserts[0]?.[6]).toBe('')
    expect(
      sql.some((statement) =>
        statement.includes(
          'GROUP BY CAST(`name` AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_0900_bin',
        ),
      ),
    ).toBe(true)
  })

  it('continues after a full page', async () => {
    const calls = new Map<string, number>()
    const conn: SqlConn = {
      query: async (statement) => {
        if (statement.includes('_sanitize_clone_watermark')) {
          return [[{ run_id: '20261028-abcd1234' }], []]
        }
        if (isTransactionStatement(statement)) return [[], []]
        if (isCount(statement)) return [[{ n: 5000 }], []]
        if (statement.includes('FROM auth_domain') && !statement.includes('JOIN')) {
          return [[{ org_id: '1', domain: 'clinic.example.org', deactivated_at: null }], []]
        }
        const seen = calls.get(statement) ?? 0
        calls.set(statement, seen + 1)
        if (seen % 2 === 1) return [[], []]
        const rows = Array.from({ length: 5000 }, (_, index) => ({
          id: String(index + 1),
          value: null,
          email: null,
          org_id: '1',
          org_type: 1,
          extra: null,
          domain: 'clinic.example.org',
          deactivated_at: null,
        }))
        return [rows, []]
      },
    }
    await applyColumnWrites(
      conn,
      schema,
      [
        row({ table: 'person', column: 'phone', action: 'scrub_fake', fake_format: 'phone' }),
        row({
          table: 'user',
          column: 'email',
          action: 'scrub_fake',
          fake_format: 'email_org_domain',
        }),
        row({
          table: 'patient',
          column: 'date_of_birth',
          action: 'keep',
          generalize: 'dob_month_cap90',
        }),
        row({
          table: 'patient',
          column: 'postal_code',
          action: 'keep',
          generalize: 'zip3_min_pop',
        }),
        row({ table: 'label', column: 'name', action: 'keep', guard: 'min_count_5_or_fake' }),
        row({ table: 'note', column: 'body', action: 'keep', guard: 'redact_error_line_200' }),
      ],
      'pepper-fixture-value',
      new Date('2026-10-28T12:00:00Z'),
      '20261028-abcd1234',
    )
    expect([...calls.values()].some((count) => count >= 2)).toBe(true)
  }, 15_000)

  it('retries a unique fake within a page and on the next page', async () => {
    const stored = new Map<string, string>()
    const digest: Digest = (pepper, parts) => {
      if (parts.length === 3) return 'ab'.repeat(32)
      return createHmac('sha256', pepper).update(parts.join('\u0000'), 'utf8').digest('hex')
    }
    const conn: SqlConn = {
      query: async (statement, params) => {
        if (statement.includes('_sanitize_clone_watermark')) {
          return [[{ run_id: '20261028-abcd1234' }], []]
        }
        if (statement.startsWith('UPDATE')) {
          const count = (params ?? []).length / 3
          for (let index = 0; index < count; index += 1) {
            const table = statement.includes('`person`') ? 'person' : 'user'
            stored.set(`${table}:${String(params?.[index * 2])}`, String(params?.[index * 2 + 1]))
          }
          return [[], []]
        }
        if (isTransactionStatement(statement)) return [[], []]
        if (isCount(statement)) return [[{ n: 3 }], []]
        if (statement.includes(' IN (')) return [[], []]
        if (statement.includes('FROM auth_domain')) {
          return [[{ org_id: '1', domain: 'rewritten.example.com', deactivated_at: null }], []]
        }
        if (statement.includes('`person`')) {
          if (params?.[0] === '0') {
            return [
              [
                { id: '1', value: 'A', org_id: 1 },
                { id: '2', value: 'B', org_id: 1 },
              ],
              [],
            ]
          }
          if (params?.[0] === '2') return [[{ id: '3', value: 'C', org_id: 1 }], []]
          return [[], []]
        }
        if (statement.includes('`user`')) {
          if (params?.[0] === '0') {
            return [
              [
                { id: '1', email: 'a@clinic.test', org_id: '1', org_type: 1 },
                { id: '2', email: 'b@clinic.test', org_id: '1', org_type: 1 },
              ],
              [],
            ]
          }
          if (params?.[0] === '2') {
            return [[{ id: '3', email: 'c@clinic.test', org_id: '1', org_type: 1 }], []]
          }
          return [[], []]
        }
        return [[], []]
      },
    }
    const unique: LiveSchema = {
      columns: [col('person', 'ehr_id', 64), col('user', 'email', 255)],
      indexes: [
        { table: 'person', indexName: 'PRIMARY', column: 'id', nonUnique: false, seq: 1 },
        { table: 'person', indexName: 'uq', column: 'org_id', nonUnique: false, seq: 1 },
        { table: 'person', indexName: 'uq', column: 'ehr_id', nonUnique: false, seq: 2 },
        { table: 'user', indexName: 'PRIMARY', column: 'id', nonUnique: false, seq: 1 },
        { table: 'user', indexName: 'uq_email', column: 'email', nonUnique: false, seq: 1 },
      ],
      foreignKeys: [],
      triggers: [],
    }
    await applyColumnWrites(
      conn,
      unique,
      [
        row({ table: 'person', column: 'ehr_id', action: 'scrub_fake', fake_format: 'opaque' }),
        row({
          table: 'user',
          column: 'email',
          action: 'scrub_fake',
          fake_format: 'email_org_domain',
        }),
      ],
      'pepper-fixture-value',
      new Date('2026-10-28T12:00:00Z'),
      '20261028-abcd1234',
      { digest, pageSize: 2 },
    )
    expect(stored.get('person:1')).not.toBe(stored.get('person:2'))
    expect(stored.get('person:1')).not.toBe(stored.get('person:3'))
    expect(stored.get('person:2')).not.toBe(stored.get('person:3'))
    expect(new Set([stored.get('user:1'), stored.get('user:2'), stored.get('user:3')]).size).toBe(3)
  })

  it('blanks an unreadable datetime on a transformed column and counts it', async () => {
    const written: unknown[] = []
    const selects: string[] = []
    const conn: SqlConn = {
      async query(sql: string, params?: unknown[]) {
        if (sql.includes('_sanitize_clone_watermark'))
          return [[{ run_id: '20261028-abcd1234' }], []]
        if (isTransactionStatement(sql)) return [[], []]
        if (isCount(sql)) return [[{ n: 2 }], []]
        if (sql.includes('starts_at') && params?.[0] === '0') {
          selects.push(sql)
          return [
            [
              { id: '4', value: 'not-a-time' },
              { id: '5', value: '2020-01-02 03:04:05' },
            ],
            [],
          ]
        }
        if (sql.startsWith('UPDATE') || sql.includes('UPDATE')) written.push(params)
        return [[], []]
      },
    }
    const live: LiveSchema = {
      columns: [
        { ...col('visit', 'starts_at', null), dataType: 'datetime', columnType: 'datetime' },
      ],
      indexes: [],
      foreignKeys: [],
      triggers: [],
    }
    const ledger = new QuarantineLedger()
    await runWithLedger(ledger, 'pepper-fixture-value', () =>
      applyColumnWrites(
        conn,
        live,
        [row({ table: 'visit', column: 'starts_at', action: 'scrub_fake', fake_format: 'opaque' })],
        'pepper-fixture-value',
        new Date('2026-10-28T12:00:00Z'),
        '20261028-abcd1234',
      ),
    )
    expect(ledger.columns()[0]?.reason_code).toBe('datetime_unreadable')
    expect(ledger.columns()[0]?.rows_affected).toBe(1)
    expect(JSON.stringify(written)).toContain('null')
    // The datetime pass reads only the rows the SQL pre-check selects, not every row.
    expect(selects.some((sql) => sql.includes('MONTH(`starts_at`) = 0'))).toBe(true)
  })
})
