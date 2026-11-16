import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { LiveSchema, SqlConn } from '../schema-coverage/liveSchema.js'
import { applySecretsNull, secretWriteKind, tokenHashDigest } from './secretsNull.js'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'secret', identifies: 'none', notes: 'fixture', ...partial }
}

function scripted(
  steps: unknown[][],
): SqlConn & { calls: Array<{ sql: string; params?: unknown[] }> } {
  const calls: Array<{ sql: string; params?: unknown[] }> = []
  return {
    calls,
    async query(sql: string, params?: unknown[]) {
      calls.push({ sql, params })
      return [steps.shift() ?? [], []]
    },
  }
}

const schema: LiveSchema = {
  columns: [
    {
      table: 'audit_log',
      column: 'details',
      dataType: 'json',
      columnType: 'json',
      characterMaximumLength: null,
      extra: '',
      nullable: false,
      columnKey: '',
    },
    {
      table: 'note',
      column: 'body',
      dataType: 'varchar',
      columnType: 'varchar(32)',
      characterMaximumLength: 32,
      extra: '',
      nullable: true,
      columnKey: '',
    },
    {
      table: 'secret',
      column: 'preview',
      dataType: 'varchar',
      columnType: 'varchar(16)',
      characterMaximumLength: 16,
      extra: '',
      nullable: false,
      columnKey: '',
    },
    {
      table: 'secret',
      column: 'locked',
      dataType: 'varchar',
      columnType: 'varchar(16)',
      characterMaximumLength: 16,
      extra: '',
      nullable: false,
      columnKey: '',
    },
    {
      table: 'workflow_access_grant',
      column: 'token_hash',
      dataType: 'char',
      columnType: 'char(64)',
      characterMaximumLength: 64,
      extra: '',
      nullable: false,
      columnKey: 'UNI',
    },
    {
      table: 'odd',
      column: 'n',
      dataType: 'int',
      columnType: 'int',
      characterMaximumLength: null,
      extra: '',
      nullable: false,
      columnKey: '',
    },
  ],
  indexes: [{ table: 'secret', indexName: 'UQ', column: 'locked', nonUnique: false, seq: 1 }],
  foreignKeys: [],
  triggers: [],
}

describe('secrets null', () => {
  it('uses the D20 digest for token_hash id 7', () => {
    expect(tokenHashDigest('appendix-test-pepper', '7')).toBe(
      'f8418ada8cd01db063736f1a5ec02d569c0539cd687d9abfca4f12865c249819',
    )
    expect(tokenHashDigest('appendix-test-pepper', '7')).toHaveLength(64)
  })

  it('picks null, json, empty, or token_hash', () => {
    expect(
      secretWriteKind(schema, entry({ table: 'note', column: 'body', action: 'secrets_null' })),
    ).toBe('null')
    expect(
      secretWriteKind(
        schema,
        entry({ table: 'audit_log', column: 'details', action: 'secrets_null' }),
      ),
    ).toBe('json')
    expect(
      secretWriteKind(
        schema,
        entry({ table: 'secret', column: 'preview', action: 'secrets_null' }),
      ),
    ).toBe('empty')
    expect(
      secretWriteKind(
        schema,
        entry({ table: 'workflow_access_grant', column: 'token_hash', action: 'secrets_null' }),
      ),
    ).toBe('token_hash')
    expect(() =>
      secretWriteKind(schema, entry({ table: 'odd', column: 'n', action: 'secrets_null' })),
    ).toThrow(/no empty value odd.n/)
    expect(() =>
      secretWriteKind(schema, entry({ table: 'secret', column: 'locked', action: 'secrets_null' })),
    ).toThrow(/no empty value/)
    expect(() =>
      secretWriteKind(schema, entry({ table: 'missing', column: 'x', action: 'secrets_null' })),
    ).toThrow(/column absent/)
    expect(() =>
      secretWriteKind(schema, entry({ table: 'note', path: 'body.x', action: 'secrets_null' })),
    ).toThrow(/secrets_null path/)
  })

  it('writes the four literals and sets revoked_at only when null', async () => {
    const conn = scripted([[{ run_id: 'run' }], [], [], [], [{ id: 7 }], []])
    const asOf = new Date('2026-03-15T00:00:00.000Z')
    await applySecretsNull(
      conn,
      schema,
      [
        entry({ table: 'note', column: 'body', action: 'secrets_null' }),
        entry({ table: 'audit_log', column: 'details', action: 'secrets_null' }),
        entry({ table: 'secret', column: 'preview', action: 'secrets_null' }),
        entry({ table: 'workflow_access_grant', column: 'token_hash', action: 'secrets_null' }),
        entry({ table: 'note', path: 'body.x', action: 'secrets_null' }),
      ],
      'appendix-test-pepper',
      asOf,
      'run',
    )
    const token = conn.calls.find(
      (call) => call.sql.startsWith('UPDATE') && call.sql.includes('token_hash'),
    )
    expect(token?.sql).toContain('CASE `id`')
    expect(token?.sql).toContain('IF(`revoked_at` IS NULL, ?, `revoked_at`)')
    expect(token?.params).toContain(
      'f8418ada8cd01db063736f1a5ec02d569c0539cd687d9abfca4f12865c249819',
    )
    expect(token?.params).toContain(asOf)
    expect(conn.calls.some((call) => call.params?.[0] === null)).toBe(true)
    expect(conn.calls.some((call) => call.params?.[0] === '{}')).toBe(true)
    expect(conn.calls.some((call) => call.params?.[0] === '')).toBe(true)
  })

  it('skips a token hash that already matches and is revoked', async () => {
    const digest = tokenHashDigest('appendix-test-pepper', '7')
    const conn = scripted([
      [{ run_id: 'run' }],
      [{ id: 7, token_hash: digest, revoked_at: '2026-01-01' }],
    ])
    await applySecretsNull(
      conn,
      schema,
      [entry({ table: 'workflow_access_grant', column: 'token_hash', action: 'secrets_null' })],
      'appendix-test-pepper',
      new Date('2026-03-15T00:00:00.000Z'),
      'run',
    )
    expect(conn.calls.some((call) => call.sql.startsWith('UPDATE'))).toBe(false)
  })
})
