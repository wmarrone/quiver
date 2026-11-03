import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { LiveSchema, SqlConn } from '../schema-coverage/liveSchema.js'
import { CLASS_B_STOPS, requireClassB, type ClassBStop } from './classB.js'
import { scanClassB } from './classBScan.js'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'operational_metadata', identifies: 'none', notes: 'fixture', ...partial }
}

const column = (table: string, name: string) => ({
  table,
  column: name,
  dataType: 'int',
  columnType: 'int',
  characterMaximumLength: null,
  extra: '',
  nullable: false,
  columnKey: '',
})

function conn(rows: (sql: string) => unknown[]): SqlConn {
  return { query: async (sql) => [rows(sql), []] }
}

const schema: LiveSchema = {
  columns: [
    column('document', 'id'),
    column('document', 'host_type'),
    column('patient', 'id'),
    column('child', 'id'),
    column('child', 'parent_id'),
    column('parent', 'id'),
  ],
  indexes: [],
  foreignKeys: [
    { table: 'child', column: 'parent_id', referencedTable: 'parent', referencedColumn: 'id' },
  ],
  triggers: [],
}

const entries = [
  entry({ table: 'document', action: 'structural_remap', remap_domain: 'document_host' }),
  entry({ table: 'patient', column: 'id', action: 'structural_remap' }),
]

describe('class B stops', () => {
  it('reports host type, minimum id, and orphan counts before any write', async () => {
    const sql: string[] = []
    await expect(
      scanClassB(
        conn((statement) => {
          sql.push(statement)
          if (statement.includes('UPDATE') || statement.includes('INSERT')) {
            throw new Error('write')
          }
          if (statement.includes('host_type')) return [{ code: 99, n: 2 }]
          return [{ n: 0 }]
        }),
        schema,
        entries,
      ),
    ).rejects.toThrow(/document\.host_type count=2/)
    expect(sql.some((statement) => statement.includes('UPDATE'))).toBe(false)
    await expect(
      scanClassB(
        conn((statement) => {
          if (statement.includes('patient') && statement.includes('<=')) return [{ n: 3 }]
          if (statement.includes('host_type')) return [{ code: 1, n: 1 }]
          return [{ n: 0 }]
        }),
        schema,
        entries,
      ),
    ).rejects.toThrow(/patient\.id count=3/)
    await expect(
      scanClassB(
        conn((statement) => {
          if (statement.includes('LEFT JOIN')) return [{ n: 1001 }]
          if (statement.includes('FROM `child`')) return [{ n: 1001 }]
          if (statement.includes('host_type')) return [{ code: 1, n: 1 }]
          return [{ n: 0 }]
        }),
        schema,
        entries,
      ),
    ).rejects.toThrow(/child\.parent_id count=1001/)
    await expect(
      scanClassB(
        conn((statement) => (statement.includes('host_type') ? [{ code: 1, n: 4 }] : [{ n: 0 }])),
        schema,
        entries,
      ),
    ).resolves.toBeUndefined()
    await expect(
      scanClassB(
        conn((statement) =>
          statement.includes('host_type') ? [{ code: 'nope', n: 1 }] : [{ n: 0 }],
        ),
        schema,
        entries,
      ),
    ).rejects.toThrow(/document\.host_type count=1/)
  })

  it('skips a host table and a foreign key that are not on the live schema', async () => {
    const bare: LiveSchema = {
      columns: [column('patient', 'id')],
      indexes: [],
      foreignKeys: [
        { table: 'patient', column: 'id', referencedTable: 'gone', referencedColumn: 'id' },
      ],
      triggers: [],
    }
    await expect(
      scanClassB({ query: async () => [undefined, []] }, bare, [
        entry({ table: 'note', action: 'structural_remap', remap_domain: 'document_host' }),
        entry({ table: 'other', action: 'structural_remap', remap_domain: 'not_a_host' }),
        entry({ table: 'patient', column: 'id', action: 'structural_remap' }),
      ]),
    ).resolves.toBeUndefined()
    await expect(
      scanClassB(
        conn((statement) =>
          statement.includes('host_type')
            ? [
                { code: 99, n: '2' },
                { code: 99, n: 'nope' },
              ]
            : [{ n: 0 }],
        ),
        schema,
        entries,
      ),
    ).rejects.toThrow(/document\.host_type count=2/)
  })

  it('names each stop from the check that can throw it', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..')
    const files: string[] = []
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) walk(path)
        else if (name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('classB.ts'))
          files.push(path)
      }
    }
    walk(root)
    const text = files.map((path) => readFileSync(path, 'utf8')).join('\n')
    for (const kind of CLASS_B_STOPS) expect(text, kind).toContain(`requireClassB('${kind}')`)
  })

  it('refuses a kind that is not planted', () => {
    expect(() => requireClassB('skip' as ClassBStop)).toThrow(/no planted case/)
  })
})
