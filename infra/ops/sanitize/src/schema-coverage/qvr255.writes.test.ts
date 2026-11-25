import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadMap } from '../map/loadMap.js'
import { applyColumnWrites } from '../transform/applyColumnWrites.js'
import { isCount, isTransactionStatement } from '../testSetup/pagedSql.js'
import type { LiveSchema, SqlConn } from './liveSchema.js'

const mapPath = fileURLToPath(new URL('../../classification-map.yaml', import.meta.url))

function emptySchema(columns: LiveSchema['columns']): LiveSchema {
  return { columns, indexes: [], foreignKeys: [], triggers: [] }
}

describe('QVR-255 column writes', () => {
  it('QVR-255 omitted_paths_json: the column guard still nulls a GUID and an email', async () => {
    const map = loadMap(mapPath)
    const updates: unknown[] = []
    const conn: SqlConn = {
      async query(sql: string, params?: unknown[]) {
        if (sql.includes('_sanitize_clone_watermark')) return [[{ run_id: 'run' }], []]
        if (isTransactionStatement(sql)) return [[], []]
        if (isCount(sql)) return [[{ n: 1 }], []]
        if (sql.startsWith('SELECT')) {
          return [
            [
              {
                id: '1',
                value: ['levelDb', '123e4567-e89b-12d3-a456-426614174000', 'person@example.com'],
              },
            ],
            [],
          ]
        }
        if (sql.startsWith('UPDATE')) updates.push(params?.[1])
        return [[], []]
      },
    }
    await applyColumnWrites(
      conn,
      emptySchema([
        {
          table: 'cdr_source_capture',
          column: 'omitted_paths_json',
          dataType: 'json',
          columnType: 'json',
          characterMaximumLength: null,
          extra: '',
          nullable: true,
          columnKey: '',
        },
      ]),
      map.map.entries.filter(
        (entry) => entry.table === 'cdr_source_capture' && entry.column === 'omitted_paths_json',
      ),
      'pepper',
      new Date('2026-11-24T00:00:00Z'),
      'run',
    )
    expect(JSON.parse(String(updates[0]))).toEqual(['levelDb', null, null])
  })

  it('QVR-255-AC3c-secret: a lowercase name-like key stays out of the write and the log', async () => {
    const chunks: string[] = []
    const original = process.stdout.write
    process.stdout.write = ((chunk: string | Uint8Array) => {
      chunks.push(String(chunk))
      return true
    }) as typeof process.stdout.write
    const calls: { sql: string; params: unknown[] }[] = []
    const conn: SqlConn = {
      async query(sql: string, params?: unknown[]) {
        if (sql.includes('_sanitize_clone_watermark')) return [[{ run_id: 'run' }], []]
        if (isTransactionStatement(sql)) return [[], []]
        if (isCount(sql)) return [[{ n: 1 }], []]
        if (sql.startsWith('SELECT')) {
          return [
            [{ id: '4', doc: [{ rel: 'self', resourceId: 'kept', smith: 'QV255SENTINEL' }] }],
            [],
          ]
        }
        calls.push({ sql, params: params ?? [] })
        return [[], []]
      },
    }
    const { applyJsonWrites } = await import('../transform/applyJsonWrites.js')
    let drops: { table: string; column: string; path: string; count: number }[] = []
    try {
      drops = await applyJsonWrites(
        conn,
        [
          {
            table: 'noah_es_event',
            class: 'phi',
            action: 'keep',
            semantic_role: 'operational_metadata',
            identifies: 'none',
            notes: 'fixture',
          },
          {
            table: 'noah_es_event',
            column: 'reference_ids_json',
            action: 'keep',
            unmapped: 'drop',
            semantic_role: 'operational_metadata',
            identifies: 'patient',
            notes: 'fixture',
          },
          {
            table: 'noah_es_event',
            path: 'reference_ids_json[].rel',
            action: 'keep',
            semantic_role: 'operational_metadata',
            identifies: 'none',
            notes: 'fixture',
          },
          {
            table: 'noah_es_event',
            path: 'reference_ids_json[].resourceId',
            action: 'scrub_fake',
            fake_format: 'opaque',
            semantic_role: 'operational_metadata',
            identifies: 'patient',
            notes: 'fixture',
          },
        ],
        'pepper',
        new Date('2026-11-24T00:00:00Z'),
        'run',
      )
    } finally {
      process.stdout.write = original
    }
    const dropCall = calls.filter((call) => call.sql.startsWith('UPDATE')).at(-1)
    const dropped = `${dropCall?.sql ?? ''}\n${JSON.stringify(dropCall?.params ?? [])}`
    const log = chunks.join('')
    expect(dropCall?.sql).toContain('UPDATE')
    expect(dropCall?.sql).toContain('reference_ids_json')
    expect(drops).toEqual([
      {
        table: 'noah_es_event',
        column: 'reference_ids_json',
        path: 'reference_ids_json[].<other>',
        count: 1,
      },
    ])
    expect(dropped).not.toContain('smith')
    expect(dropped).not.toContain('QV255SENTINEL')
    expect(log).not.toContain('smith')
    expect(log).not.toContain('QV255SENTINEL')
    expect(log).toContain('reference_ids_json[].<other>')
  })
})
