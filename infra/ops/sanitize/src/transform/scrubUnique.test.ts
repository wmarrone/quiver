import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { LiveIndex, LiveSchema, SqlConn } from '../schema-coverage/liveSchema.js'
import type { Digest } from './fakeFormats.js'
import { assignWithCollisions, columnConflicts, scopeKey, uniqueScope } from './scrubUnique.js'

const pepper = 'appendix-test-pepper'

function index(table: string, indexName: string, column: string, seq: number): LiveIndex {
  return { table, indexName, column, nonUnique: false, seq }
}

function schema(indexes: LiveIndex[]): LiveSchema {
  return { columns: [], indexes, foreignKeys: [], triggers: [] }
}

const digest: Digest = (key, parts) => {
  if (parts.length === 3) return 'ab'.repeat(32)
  return createHmac('sha256', key).update(parts.join('\u0000'), 'utf8').digest('hex')
}

describe('unique scope and collision probes', () => {
  it('uses the tightest companion list and a stable scope key', () => {
    const loose = schema([
      index('person', 'PRIMARY', 'id', 1),
      index('person', 'wide', 'org_id', 1),
      index('person', 'wide', 'system', 2),
      index('person', 'wide', 'ehr_id', 3),
      index('person', 'tight', 'org_id', 1),
      index('person', 'tight', 'ehr_id', 2),
    ])
    expect(uniqueScope(loose, 'person', 'ehr_id')).toEqual({
      unique: true,
      companions: ['org_id'],
    })
    expect(uniqueScope(loose, 'person', 'missing')).toEqual({ unique: false, companions: [] })
    const global = schema([index('user', 'uq_email', 'email', 1)])
    expect(uniqueScope(global, 'user', 'email')).toEqual({ unique: true, companions: [] })
    const widerSecond = schema([
      index('person', 'tight', 'org_id', 1),
      index('person', 'tight', 'ehr_id', 2),
      index('person', 'wide', 'org_id', 1),
      index('person', 'wide', 'system', 2),
      index('person', 'wide', 'ehr_id', 3),
    ])
    expect(uniqueScope(widerSecond, 'person', 'ehr_id').companions).toEqual(['org_id'])
    expect(scopeKey([null, 7, 'a'])).toBe('\u00007\u0000a')
    expect(scopeKey([])).toBe('')
  })

  it('ignores the row being written and keeps another row in its scope', async () => {
    const sql: string[] = []
    const conn: SqlConn = {
      query: async (statement) => {
        sql.push(statement)
        return [
          [
            { id: 1, value: 'mine', org_id: 7 },
            { id: 2, value: 'taken', org_id: 7 },
            { id: 3, value: null, org_id: 7 },
          ],
          [],
        ]
      },
    }
    const empty = await columnConflicts(conn, 'person', 'ehr_id', ['org_id'], new Map([['1', '']]))
    expect(empty.size).toBe(0)
    expect(sql).toHaveLength(0)
    const found = await columnConflicts(
      conn,
      'person',
      'ehr_id',
      ['org_id'],
      new Map([
        ['1', 'mine'],
        ['9', 'taken'],
      ]),
    )
    expect(found.get('7')?.has('taken')).toBe(true)
    expect(found.get('7')?.has('mine')).toBe(false)
    expect(sql[0]).toContain('`org_id`')
  })

  it('retries when the probe finds the fake, and stops after the probe budget', async () => {
    const existing = new Map<string, Set<string>>()
    let probes = 0
    const assigned = await assignWithCollisions(
      {
        pepper,
        table: 'person',
        column: 'ehr_id',
        format: 'opaque',
        maxLength: 64,
        unique: true,
        digest,
        existingByScope: existing,
        rows: [
          { id: '1', value: 'A', scopeKey: '7' },
          { id: '2', value: '', scopeKey: '7' },
          { id: '3', value: null, scopeKey: '7' },
        ],
      },
      async (chosen) => {
        probes += 1
        const first = 'abababababababababababababababab'
        if (probes === 1) return new Map([['7', new Set([String(chosen.get('1'))])]])
        return new Map([['7', new Set([first])]])
      },
    )
    expect(probes).toBe(2)
    expect(assigned.get('1')).not.toBe('abababababababababababababababab')
    expect(existing.get('7')?.has(String(assigned.get('1')))).toBe(true)
    let skipped = 0
    await assignWithCollisions(
      {
        pepper,
        table: 'person',
        column: 'ehr_id',
        format: 'opaque',
        maxLength: 64,
        existingByScope: new Map(),
        rows: [{ id: '1', value: 'A' }],
      },
      async () => {
        skipped += 1
        return new Map()
      },
    )
    expect(skipped).toBe(0)
    await expect(
      assignWithCollisions(
        {
          pepper,
          table: 'person',
          column: 'ehr_id',
          format: 'opaque',
          maxLength: 64,
          unique: true,
          digest,
          existingByScope: new Map(),
          rows: [{ id: '1', value: 'A', scopeKey: '' }],
        },
        async () => {
          probes += 1
          return new Map([['', new Set([`extra-${probes}`])]])
        },
      ),
    ).rejects.toThrow(/collision attempts exhausted/)
  })
})
