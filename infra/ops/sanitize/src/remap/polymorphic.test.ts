import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { auditDomain, hostDomain } from './polymorphic.js'
import { applyPolymorphic } from './polymorphic.js'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'operational_metadata', identifies: 'none', notes: 'fixture', ...partial }
}

describe('polymorphic codebooks', () => {
  it('maps host codes and sends unknown audit types to audit_unlisted', () => {
    expect(hostDomain('document_host', 1)).toBe('org')
    expect(hostDomain('external_credential_host', 6)).toBe('vendor')
    expect(() => hostDomain('other', 1)).toThrow(/unknown host codebook other/)
    expect(() => hostDomain('document_host', 9)).toThrow(/unknown host_type 9 on document_host/)
    expect(auditDomain('organization')).toBe('org')
    expect(auditDomain('made_up_type')).toBe('audit_unlisted')
  })

  it('rewrites host ids and unlisted resource ids', async () => {
    const calls: Array<{ sql: string; params?: unknown[] }> = []
    const conn: SqlConn = {
      async query(sql: string, params?: unknown[]) {
        calls.push({ sql, params })
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('host_type')) {
          return [
            [
              { id: 1, host_type: 1, host_id: 10 },
              { id: 2, host_type: 1, host_id: null },
            ],
            [],
          ]
        }
        if (sql.includes('resource_type')) {
          return [[{ id: 3, resource_type: 'made_up_type', resource_id: 42 }], []]
        }
        if (sql.includes('old_id')) return [[{ old_id: 10, new_id: 2 }], []]
        return [[], []]
      },
    }
    await applyPolymorphic(
      conn,
      [
        entry({
          table: 'document',
          column: 'host_id',
          action: 'structural_remap',
          remap_format: 'host_id',
          remap_domain: 'document_host',
        }),
        entry({ table: 'skip', action: 'keep', remap_format: 'host_id' }),
        entry({
          table: 'audit_log',
          column: 'resource_id',
          action: 'structural_remap',
          remap_format: 'resource_id',
        }),
      ],
      'appendix-test-pepper',
      'run',
    )
    expect(calls.some((call) => JSON.stringify(call.params ?? []).includes('audit_unlisted'))).toBe(
      true,
    )
    expect(calls.filter((call) => call.sql.startsWith('UPDATE `document`'))).toHaveLength(1)
    const unknown: SqlConn = {
      async query(sql: string) {
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('host_type')) return [[{ id: 1, host_type: 99, host_id: 10 }], []]
        return [[], []]
      },
    }
    await expect(
      applyPolymorphic(
        unknown,
        [
          entry({
            table: 'document',
            column: 'host_id',
            action: 'structural_remap',
            remap_format: 'host_id',
            remap_domain: 'document_host',
          }),
        ],
        'appendix-test-pepper',
        'run',
      ),
    ).rejects.toThrow(/unknown host_type 99/)
    const listedCalls: string[] = []
    const listed: SqlConn = {
      async query(sql: string, params?: unknown[]) {
        listedCalls.push(sql)
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('resource_type'))
          return [[{ id: 1, resource_type: 'org', resource_id: 10 }], []]
        if (sql.includes('old_id')) return [[], []]
        if (sql.startsWith('UPDATE')) return [[{ affectedRows: 1 } as unknown as unknown[]], []]
        void params
        return [[], []]
      },
    }
    await applyPolymorphic(
      listed,
      [
        entry({
          table: 'audit_log',
          column: 'resource_id',
          action: 'structural_remap',
          remap_format: 'resource_id',
        }),
      ],
      'appendix-test-pepper',
      'run',
    )
    const cleared = listedCalls.find((sql) => sql.startsWith('UPDATE `audit_log`'))
    expect(cleared).toContain('resource_id')
  })
})
