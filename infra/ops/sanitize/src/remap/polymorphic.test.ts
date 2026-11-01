import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { LiveSchema, SqlConn } from '../schema-coverage/liveSchema.js'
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
          orphan_policy: 'clear',
        }),
      ],
      'appendix-test-pepper',
      'run',
    )
    const cleared = listedCalls.find((sql) => sql.startsWith('UPDATE `audit_log`'))
    expect(cleared).toContain('resource_id')
  })

  it('aborts a missing host id and an empty parent map', async () => {
    const missing: SqlConn = {
      async query(sql: string) {
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('host_type')) return [[{ id: 1, host_type: 1, host_id: 99 }], []]
        if (sql.includes('old_id')) return [[{ old_id: 1, new_id: 2 }], []]
        if (sql.includes('row_count')) return [[{ row_count: 1 }], []]
        return [[], []]
      },
    }
    await expect(
      applyPolymorphic(
        missing,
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
    ).rejects.toThrow(/orphan foreign key document.host_id count=1/)
    const empty: SqlConn = {
      async query(sql: string) {
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('host_type')) return [[{ id: 1, host_type: 1, host_id: 10 }], []]
        if (sql.includes('row_count')) return [[{ row_count: 1 }], []]
        return [[], []]
      },
    }
    const schema: LiveSchema = {
      columns: [
        {
          table: 'org',
          column: 'id',
          dataType: 'int',
          columnType: 'int',
          characterMaximumLength: null,
          extra: '',
          nullable: false,
          columnKey: 'PRI',
        },
      ],
      indexes: [],
      foreignKeys: [],
      triggers: [],
    }
    await expect(
      applyPolymorphic(
        empty,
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
        'local',
        schema,
      ),
    ).rejects.toThrow(/empty id map document.host_id/)
  })

  it('deletes an orphan host row when the policy says delete_row', async () => {
    const calls: string[] = []
    const conn: SqlConn = {
      async query(sql: string) {
        calls.push(sql)
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('host_type')) return [[{ id: '9', host_type: 1, host_id: 99 }], []]
        if (sql.includes('old_id')) return [[{ old_id: 10, new_id: 2 }], []]
        if (sql.includes('row_count')) return [[{ row_count: '4' }], []]
        return [[], []]
      },
    }
    const tallies = await applyPolymorphic(
      conn,
      [
        entry({
          table: 'document',
          column: 'host_id',
          action: 'structural_remap',
          remap_format: 'host_id',
          remap_domain: 'document_host',
          orphan_policy: 'delete_row',
        }),
      ],
      'appendix-test-pepper',
      'run',
    )
    expect(tallies).toEqual([{ table: 'document', column: 'host_id', cleared: 0, deleted: 1 }])
    expect(calls.some((sql) => sql.startsWith('DELETE FROM `document`'))).toBe(true)
  })

  it('refuses to clear a required host id', async () => {
    const calls: string[] = []
    const conn: SqlConn = {
      async query(sql: string) {
        calls.push(sql)
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('host_type')) return [[{ id: 9, host_type: 1, host_id: 99 }], []]
        if (sql.includes('old_id')) return [[{ old_id: 10, new_id: 2 }], []]
        if (sql.includes('row_count')) return [[{ row_count: 1 }], []]
        return [[], []]
      },
    }
    const schema: LiveSchema = {
      columns: [
        {
          table: 'document',
          column: 'host_id',
          dataType: 'int',
          columnType: 'int',
          characterMaximumLength: null,
          extra: '',
          nullable: false,
          columnKey: '',
        },
      ],
      indexes: [],
      foreignKeys: [],
      triggers: [],
    }
    await expect(
      applyPolymorphic(
        conn,
        [
          entry({
            table: 'document',
            column: 'host_id',
            action: 'structural_remap',
            remap_format: 'host_id',
            remap_domain: 'document_host',
            orphan_policy: 'clear',
          }),
        ],
        'appendix-test-pepper',
        'run',
        'prod-clone',
        schema,
      ),
    ).rejects.toThrow(/clear on required column document.host_id/)
    expect(calls.some((sql) => sql.includes('SET `host_id` = NULL'))).toBe(false)
  })

  it('keeps a setting key, clears a deleted resource id, and aborts an empty surrogate map', async () => {
    const rules = [
      {
        resource_type: 'platform_setting',
        action: 'keep' as const,
        notes: 'Setting key, not a row id.',
      },
    ]
    const rows = [
      { id: 1, resource_type: 'platform_setting', resource_id: 77 },
      { id: 2, resource_type: 'assistant_oauth_grant', resource_id: 88 },
    ]
    const entries = [
      entry({ table: 'platform_setting', action: 'keep', class: 'safe' }),
      entry({ table: 'assistant_oauth_grant', action: 'delete_rows', class: 'delete_rows' }),
      entry({
        table: 'audit_log',
        column: 'resource_id',
        action: 'structural_remap',
        remap_format: 'resource_id',
        orphan_policy: 'clear',
      }),
    ]
    const schema: LiveSchema = {
      columns: ['platform_setting', 'assistant_oauth_grant', 'audit_log'].map((table) => ({
        table,
        column: 'id',
        dataType: 'int',
        columnType: 'int',
        characterMaximumLength: null,
        extra: '',
        nullable: false,
        columnKey: 'PRI',
      })),
      indexes: [],
      foreignKeys: [],
      triggers: [],
    }
    schema.columns.push({
      table: 'audit_log',
      column: 'resource_id',
      dataType: 'int',
      columnType: 'int',
      characterMaximumLength: null,
      extra: '',
      nullable: true,
      columnKey: '',
    })
    const updates: Array<{ sql: string; params?: unknown[] }> = []
    const conn: SqlConn = {
      async query(sql: string, params?: unknown[]) {
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('resource_type')) return [rows, []]
        if (sql.startsWith('UPDATE')) {
          updates.push({ sql, params })
          return [[], []]
        }
        if (sql.includes('row_count')) return [[{ row_count: rows.length }], []]
        return [[], []]
      },
    }
    const original = process.stdout.write
    let logged = ''
    process.stdout.write = ((chunk: string | Uint8Array) => {
      logged += String(chunk)
      return true
    }) as typeof process.stdout.write
    try {
      for (const source of ['local', 'prod-clone'] as const) {
        updates.length = 0
        logged = ''
        const tallies = await applyPolymorphic(
          conn,
          entries,
          'appendix-test-pepper',
          'run',
          source,
          schema,
          rules,
        )
        expect(tallies).toEqual([
          { table: 'audit_log', column: 'resource_id', cleared: 1, deleted: 0 },
        ])
        expect(updates).toEqual([
          { sql: 'UPDATE `audit_log` SET `resource_id` = NULL WHERE `id` = ?', params: ['2'] },
        ])
        expect(logged).toContain('orphan foreign key audit_log.resource_id {"count":1}')
      }
    } finally {
      process.stdout.write = original
    }
    const orgSchema: LiveSchema = {
      columns: [
        {
          table: 'org',
          column: 'id',
          dataType: 'int',
          columnType: 'int',
          characterMaximumLength: null,
          extra: '',
          nullable: false,
          columnKey: 'PRI',
        },
      ],
      indexes: [],
      foreignKeys: [],
      triggers: [],
    }
    const aborting: SqlConn = {
      async query(sql: string) {
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('resource_type'))
          return [[{ id: 3, resource_type: 'org', resource_id: 10 }], []]
        if (sql.includes('row_count')) return [[{ row_count: 1 }], []]
        return [[], []]
      },
    }
    await expect(
      applyPolymorphic(
        aborting,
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
        'prod-clone',
        orgSchema,
        rules,
      ),
    ).rejects.toThrow(/empty id map audit_log.resource_id/)
  })

  it('clears a resource type whose codebook table is delete_rows', async () => {
    const updates: Array<{ sql: string; params?: unknown[] }> = []
    const conn: SqlConn = {
      async query(sql: string, params?: unknown[]) {
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('resource_type'))
          return [[{ id: 4, resource_type: 'organization', resource_id: 10 }], []]
        if (sql.startsWith('UPDATE')) {
          updates.push({ sql, params })
          return [[], []]
        }
        if (sql.includes('row_count')) return [[{ row_count: 1 }], []]
        return [[], []]
      },
    }
    const schema: LiveSchema = {
      columns: [
        {
          table: 'org',
          column: 'id',
          dataType: 'int',
          columnType: 'int',
          characterMaximumLength: null,
          extra: '',
          nullable: false,
          columnKey: 'PRI',
        },
      ],
      indexes: [],
      foreignKeys: [],
      triggers: [],
    }
    const tallies = await applyPolymorphic(
      conn,
      [
        entry({ table: 'org', action: 'delete_rows', class: 'delete_rows' }),
        entry({
          table: 'audit_log',
          column: 'resource_id',
          action: 'structural_remap',
          remap_format: 'resource_id',
        }),
      ],
      'appendix-test-pepper',
      'run',
      'prod-clone',
      schema,
    )
    expect(tallies).toEqual([{ table: 'audit_log', column: 'resource_id', cleared: 1, deleted: 0 }])
    expect(updates).toEqual([
      { sql: 'UPDATE `audit_log` SET `resource_id` = NULL WHERE `id` = ?', params: ['4'] },
    ])
  })
})
