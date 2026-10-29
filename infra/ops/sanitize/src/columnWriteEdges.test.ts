import { describe, expect, it } from 'vitest'
import type { LiveSchema, SqlConn } from './schema-coverage/liveSchema.js'
import type { MapEntry } from './map/mapSchema.js'
import { applyColumnWrites } from './transform/applyColumnWrites.js'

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
    col('patient', 'date_of_birth', null),
    col('patient', 'postal_code', 16),
    col('note', 'body', null),
    col('label', 'name', 32),
    col('doc', 'data', null),
  ],
  indexes: [],
  foreignKeys: [],
  triggers: [],
}

function page(sql: string, params: unknown[] | undefined): Record<string, unknown>[] {
  if (sql.includes('_sanitize_clone_watermark')) return [{ run_id: '20261028-abcd1234' }]
  if (sql.includes('auth_domain a JOIN org'))
    return [{ id: '2', domain: 'clinic.example.org', org_type: 1 }]
  if (sql.includes('FROM auth_domain'))
    return [{ org_id: '2', domain: 'clinic.example.org', deactivated_at: null }]
  if (sql.includes('FROM user u')) {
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
      { id: '10', value: '{oops' },
    ]
  if (sql.includes('`empty`')) return []
  return []
}

describe('applyColumnWrites edges', () => {
  it('rewrites, scrubs, generalizes, and guards one page', async () => {
    const sql: string[] = []
    const updates: unknown[][] = []
    const conn: SqlConn = {
      query: async (statement, params) => {
        sql.push(statement)
        if (statement.includes('UPDATE `label`')) updates.push([...(params ?? [])])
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
    expect(updates).toHaveLength(1)
    expect(updates[0]).toContain('4')
    expect(updates[0]).not.toContain('5')
  })

  it('continues after a full page', async () => {
    const calls = new Map<string, number>()
    const conn: SqlConn = {
      query: async (statement) => {
        if (statement.includes('_sanitize_clone_watermark')) {
          return [[{ run_id: '20261028-abcd1234' }], []]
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
  })
})
