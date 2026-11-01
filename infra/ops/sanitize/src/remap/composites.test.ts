import { describe, expect, it } from 'vitest'
import type { LiveSchema, SqlConn } from '../schema-coverage/liveSchema.js'
import {
  applyComposites,
  parseIdempotency,
  remapIdempotencyKey,
  remapRunId,
  remapScopeKey,
  remapTriggerKey,
} from './composites.js'

const lookup = (domain: string, oldId: string): string | undefined => {
  const table: Record<string, Record<string, string>> = {
    org: { '10': '2' },
    location: { '20': '3' },
    operating_unit: { '30': '1' },
    cdr_visit: { '7': '4' },
    cdr_patient_device: { '8': '5' },
    cdr_ingestion_run: { '15': '9' },
  }
  return table[domain]?.[oldId]
}

const slug = 'abcdefghijklmnopqrstuvwx'
const idem = `noah-es-${slug}-tenant-1-0123456789ab`

describe('composite keys', () => {
  it('rewrites the three scope forms and both trigger forms', () => {
    expect(remapScopeKey(null, lookup, 't.scope_key')).toBeNull()
    expect(remapScopeKey('org:10', lookup, 't.scope_key')).toBe('org:2')
    expect(remapScopeKey('org:10:loc:20', lookup, 't.scope_key')).toBe('org:2:loc:3')
    expect(remapScopeKey('org:10:ou:30', lookup, 't.scope_key')).toBe('org:2:ou:1')
    expect(remapScopeKey('org:10:unattributed', lookup, 't.scope_key')).toBe('org:2:unattributed')
    expect(() => remapScopeKey('org:99', lookup, 't.scope_key')).toThrow(/dangling id t.scope_key/)
    expect(remapTriggerKey(null, lookup, 't.trigger_key')).toBeNull()
    expect(remapTriggerKey('visit:7', lookup, 't.trigger_key')).toBe('visit:4')
    expect(remapTriggerKey('visit:99', lookup, 't.trigger_key')).toBeNull()
    expect(remapTriggerKey('device:8', lookup, 't.trigger_key')).toBe('device:5')
    expect(remapTriggerKey('device:99', lookup, 't.trigger_key')).toBeNull()
    expect(() => remapTriggerKey('person:1', lookup, 't.trigger_key')).toThrow(
      /trigger_key mismatch t.trigger_key/,
    )
  })

  it('keeps tenant and hash, nulls a bad idempotency key, and remaps run ids', () => {
    expect(parseIdempotency(idem)).toMatchObject({
      slug,
      tenantId: 'tenant-1',
      hash: '0123456789ab',
      reconnect: '',
    })
    expect(parseIdempotency(`${idem}-r3`)?.reconnect).toBe('-r3')
    expect(parseIdempotency('not-a-key')).toBeNull()
    expect(parseIdempotency(`zzzz-${slug}-tenant-1-0123456789ab`)).toBeNull()
    expect(parseIdempotency('noah-es-short-tenant-0123456789ab')).toBeNull()
    expect(parseIdempotency(`noah-es-${slug}--0123456789ab`)).toBeNull()
    const next = remapIdempotencyKey(idem, () => '95c405b0967757595f051ee3')
    expect(next).toBe('noah-es-95c405b0967757595f051ee3-tenant-1-0123456789ab')
    expect(remapIdempotencyKey(null, () => 'x')).toBeNull()
    expect(remapIdempotencyKey('nope', () => 'x')).toBeNull()
    expect(remapRunId(null, lookup, 't.run_id')).toBeNull()
    expect(remapRunId('15', lookup, 't.run_id')).toBe('9')
    expect(() => remapRunId('run-15', lookup, 't.run_id')).toThrow(
      /run_id is not a decimal id t.run_id/,
    )
  })

  it('writes column values from the id map', async () => {
    const calls: string[] = []
    const conn: SqlConn = {
      async query(sql: string, params?: unknown[]) {
        calls.push(sql)
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('old_id')) {
          const domain = String(params?.[0] ?? '')
          const pairs: Record<string, [number, number]> = {
            org: [10, 2],
            cdr_visit: [7, 4],
            cdr_ingestion_run: [15, 9],
          }
          const pair = pairs[domain]
          return [pair === undefined ? [] : [{ old_id: pair[0], new_id: pair[1] }], []]
        }
        if (sql.includes('old_slug'))
          return [[{ old_slug: slug, new_slug: '95c405b0967757595f051ee3' }], []]
        if (sql.includes('`scope_key`'))
          return [
            [
              { id: 1, value: 'org:10' },
              { id: 2, value: null },
            ],
            [],
          ]
        if (sql.includes('`trigger_key`')) return [[{ id: 1, value: 'visit:7' }], []]
        if (sql.includes('`idempotency_key`')) {
          return [
            [
              { id: 1, value: idem },
              { id: 2, value: idem.replace(slug, 'b'.repeat(24)) },
            ],
            [],
          ]
        }
        if (sql.includes('`run_id`'))
          return [
            [
              { id: 1, value: '15' },
              { id: 2, value: 15 },
            ],
            [],
          ]
        return [[], []]
      },
    }
    const base = {
      action: 'structural_remap' as const,
      semantic_role: 'operational_metadata' as const,
      identifies: 'none' as const,
      notes: 'fixture',
    }
    await applyComposites(
      conn,
      [
        { ...base, table: 'vcp_plan_unit', column: 'scope_key', remap_format: 'scope_key' },
        {
          ...base,
          table: 'marketing_support_list',
          column: 'trigger_key',
          remap_format: 'trigger_key',
        },
        {
          ...base,
          table: 'noah_es_event',
          column: 'idempotency_key',
          remap_format: 'idempotency_key',
        },
        { ...base, table: 'noah_es_event', column: 'run_id', remap_format: 'run_id' },
        { ...base, table: 'ignored', path: 'payload.x', remap_format: 'scope_key' },
      ],
      'appendix-test-pepper',
      'run',
    )
    expect(calls.some((sql) => sql.includes('`scope_key`') && sql.startsWith('UPDATE'))).toBe(true)
    const numeric: SqlConn = {
      async query(sql: string) {
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('_sanitize_')) return [[], []]
        if (sql.includes('`scope_key`')) return [[{ id: 1, value: 10 }], []]
        return [[], []]
      },
    }
    await expect(
      applyComposites(
        numeric,
        [{ ...base, table: 'vcp_plan_unit', column: 'scope_key', remap_format: 'scope_key' }],
        'appendix-test-pepper',
        'run',
      ),
    ).rejects.toThrow(/scope_key mismatch/)
  })

  it('clears trigger orphans and aborts a required column or a leftover key', async () => {
    const base = {
      action: 'structural_remap' as const,
      semantic_role: 'operational_metadata' as const,
      identifies: 'none' as const,
      notes: 'fixture',
      table: 'marketing_support_list_membership',
      column: 'trigger_key',
      remap_format: 'trigger_key' as const,
      orphan_policy: 'clear' as const,
    }
    const live = (nullable: boolean): LiveSchema => ({
      columns: [
        {
          table: base.table,
          column: 'trigger_key',
          dataType: 'varchar',
          columnType: 'varchar(64)',
          characterMaximumLength: 64,
          extra: '',
          nullable,
          columnKey: '',
        },
      ],
      indexes: [],
      foreignKeys: [],
      triggers: [],
    })
    const calls: string[] = []
    const conn: SqlConn = {
      async query(sql: string) {
        calls.push(sql)
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('orphan_count') && sql.includes('1 = 1'))
          return [[{ orphan_count: '20' }], []]
        if (sql.includes('orphan_count')) return [[{ orphan_count: 1 }], []]
        if (sql.includes('old_id')) return [[{ old_id: 7, new_id: 4 }], []]
        if (sql.includes('old_slug')) return [[], []]
        if (sql.includes('`trigger_key`')) return [[{ id: 1, value: 'visit:7' }], []]
        return [[], []]
      },
    }
    const hash = (): string => '95c405b0967757595f051ee3'
    const tallies = await applyComposites(
      conn,
      [base],
      'appendix-test-pepper',
      'run',
      hash,
      'prod-clone',
      live(true),
    )
    expect(tallies[0]?.cleared).toBe(2)
    expect(calls.some((sql) => sql.startsWith('UPDATE') && sql.includes('NULL'))).toBe(true)
    await expect(
      applyComposites(conn, [base], 'appendix-test-pepper', 'run', hash, 'prod-clone', live(false)),
    ).rejects.toThrow(/clear on required column/)
    const leftover: SqlConn = {
      async query(sql: string) {
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('orphan_count')) return [[{ orphan_count: 0 }], []]
        if (sql.includes('`trigger_key`')) return [[{ id: 1, value: 'visit:99' }], []]
        return [[], []]
      },
    }
    await expect(
      applyComposites(
        leftover,
        [{ ...base, orphan_policy: 'fail' }],
        'appendix-test-pepper',
        'run',
      ),
    ).rejects.toThrow(/orphan foreign key/)
    const over: SqlConn = {
      async query(sql: string) {
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('orphan_count')) return [[{ orphan_count: 5000 }], []]
        return [[], []]
      },
    }
    await expect(applyComposites(over, [base], 'appendix-test-pepper', 'run')).rejects.toThrow(
      /count=10000/,
    )
  })
})
