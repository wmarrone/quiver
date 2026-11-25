import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadMap } from '../map/loadMap.js'
import type { MapEntry } from '../map/mapSchema.js'
import type { LiveSchema, SqlConn } from './liveSchema.js'
import { applySecretsNull } from '../sql/secretsNull.js'
import { stripUnmapped } from './dropUnmapped.js'
import { applyJsonWrites } from '../transform/applyJsonWrites.js'
import { caseWrites, isCount, isTransactionStatement } from '../testSetup/pagedSql.js'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'operational_metadata', identifies: 'none', notes: 'fixture', ...partial }
}

describe('drop unmapped vendor keys', () => {
  it('removes an unknown vendor key and keeps a stopped secrets path', () => {
    const counts = new Map<string, number>()
    const mapped = new Set(['data.source', 'data.stub', 'data.payload'])
    const next = stripUnmapped(
      { source: 'sample-data', stub: true, foo: 'vendor-token', payload: { raw: 'keep-me' } },
      'data',
      mapped,
      new Set(['data.payload']),
      counts,
    )
    expect(next).toEqual({ source: 'sample-data', stub: true, payload: { raw: 'keep-me' } })
    expect(counts.get('data.<other>')).toBe(1)
    expect(JSON.stringify(next)).not.toContain('vendor-token')
    const nested = new Map<string, number>()
    expect(
      stripUnmapped(
        { ears: [{ transducer: 'air', surprise: 1 }], kept: 'yes' },
        'data',
        new Set(['data.ears[].transducer', 'data.kept']),
        new Set(),
        nested,
      ),
    ).toEqual({ ears: [{ transducer: 'air' }], kept: 'yes' })
    expect(nested.get('data.ears[].<other>')).toBe(1)
    const emptied = new Map<string, number>()
    expect(stripUnmapped([{ extra: true }], 'blob', new Set(), new Set(), emptied)).toEqual([])
    expect(emptied.get('blob.<other>')).toBe(1)
    const stopped = [{ rel: 'patient' }]
    expect(
      stripUnmapped(
        stopped,
        'reference_ids_json',
        new Set(['reference_ids_json[]']),
        new Set(['reference_ids_json[]']),
        new Map(),
      ),
    ).toBe(stopped)
    expect(stripUnmapped('scalar', 'data', new Set(), new Set(), new Map())).toBe('scalar')
    expect(
      stripUnmapped(['air'], 'data.tags', new Set(['data.tags[]']), new Set(), new Map()),
    ).toEqual(['air'])
  })

  it('writes the stripped document and names the path in the report', async () => {
    const chunks: string[] = []
    const original = process.stdout.write
    process.stdout.write = ((chunk: string | Uint8Array) => {
      chunks.push(String(chunk))
      return true
    }) as typeof process.stdout.write
    const updates: unknown[] = []
    const conn: SqlConn = {
      async query(sql: string, params?: unknown[]) {
        if (sql.includes('_sanitize_clone_watermark')) return [[{ run_id: 'run' }], []]
        if (isTransactionStatement(sql)) return [[], []]
        if (isCount(sql)) return [[{ n: 1 }], []]
        if (sql.startsWith('SELECT')) {
          return [
            [{ id: '4', doc: { source: 'sample-data', stub: true, foo: 'vendor-token' } }],
            [],
          ]
        }
        for (const write of caseWrites(sql, params) ?? []) updates.push(write.value)
        return [[], []]
      },
    }
    try {
      await applyJsonWrites(
        conn,
        [
          entry({ table: 'cdr_patient_measure', class: 'phi', action: 'keep' }),
          entry({
            table: 'cdr_patient_measure',
            column: 'data',
            action: 'keep',
            unmapped: 'drop',
          }),
          entry({ table: 'cdr_patient_measure', path: 'data.source', action: 'keep' }),
          entry({ table: 'cdr_patient_measure', path: 'data.stub', action: 'keep' }),
        ],
        'appendix-test-pepper',
        new Date('2026-10-31T00:00:00Z'),
        'run',
      )
    } finally {
      process.stdout.write = original
    }
    expect(JSON.parse(String(updates[0]))).toEqual({ source: 'sample-data', stub: true })
    const report = chunks.join('')
    expect(report).toContain('dropped json path cdr_patient_measure.data.<other>')
    expect(report).not.toContain('data.foo')
    expect(report).not.toContain('vendor-token')
  })

  it('leaves a fully mapped document unchanged and refuses text that is not JSON', async () => {
    const mapped: SqlConn = {
      async query(sql: string) {
        if (sql.includes('_sanitize_clone_watermark')) return [[{ run_id: 'run' }], []]
        if (isTransactionStatement(sql)) return [[], []]
        if (isCount(sql)) return [[{ n: 1 }], []]
        if (sql.startsWith('SELECT')) {
          return [[{ id: '4', doc: { source: 'sample-data', stub: true } }], []]
        }
        throw new Error('unexpected write')
      },
    }
    await applyJsonWrites(
      mapped,
      [
        entry({ table: 'cdr_patient_measure', class: 'phi', action: 'keep' }),
        entry({ table: 'cdr_patient_measure', column: 'data', action: 'keep', unmapped: 'drop' }),
        entry({ table: 'cdr_patient_measure', path: 'data.source', action: 'keep' }),
        entry({ table: 'cdr_patient_measure', path: 'data.stub', action: 'keep' }),
      ],
      'appendix-test-pepper',
      new Date('2026-10-31T00:00:00Z'),
      'run',
    )
    const broken: SqlConn = {
      async query(sql: string) {
        if (sql.includes('_sanitize_clone_watermark')) return [[{ run_id: 'run' }], []]
        if (isTransactionStatement(sql)) return [[], []]
        if (isCount(sql)) return [[{ n: 1 }], []]
        return [[{ id: '4', doc: '{' }], []]
      },
    }
    await expect(
      applyJsonWrites(
        broken,
        [
          entry({ table: 'cdr_patient_measure', class: 'phi', action: 'keep' }),
          entry({ table: 'cdr_patient_measure', column: 'data', action: 'keep', unmapped: 'drop' }),
          entry({ table: 'cdr_patient_measure', path: 'data.source', action: 'keep' }),
        ],
        'appendix-test-pepper',
        new Date('2026-10-31T00:00:00Z'),
        'run',
      ),
    ).rejects.toThrow(/unparseable json/)
  })
})

describe('safe table secrets', () => {
  it('nulls a safe table secrets_null column', async () => {
    const loaded = loadMap(fileURLToPath(new URL('../../classification-map.yaml', import.meta.url)))
    const secret = loaded.map.entries.find(
      (row) =>
        row.table === 'noah_es_connection' && row.column === 'event_notification_secret_ciphertext',
    )
    expect(secret?.action).toBe('secrets_null')
    const schema: LiveSchema = {
      columns: [
        {
          table: 'noah_es_connection',
          column: 'event_notification_secret_ciphertext',
          dataType: 'text',
          columnType: 'text',
          characterMaximumLength: null,
          extra: '',
          nullable: true,
          columnKey: '',
        },
      ],
      indexes: [],
      foreignKeys: [],
      triggers: [],
    }
    const calls: Array<{ sql: string; params?: unknown[] }> = []
    const conn: SqlConn = {
      async query(sql: string, params?: unknown[]) {
        calls.push({ sql, params })
        if (sql.includes('_sanitize_clone_watermark')) return [[{ run_id: 'run' }], []]
        return [[], []]
      },
    }
    await applySecretsNull(
      conn,
      schema,
      [secret as MapEntry],
      'appendix-test-pepper',
      new Date(),
      'run',
    )
    const update = calls.find((call) => call.sql.startsWith('UPDATE'))
    expect(update?.sql).toContain('event_notification_secret_ciphertext')
    expect(update?.params?.[0]).toBeNull()
  })

  it('QVR-255-DROP-WARNING-UNIT: a wrong-shape mapped path is recorded as itself', () => {
    const mapped = new Set(['data.ears[].transducer'])
    const text = new Map<string, number>()
    expect(stripUnmapped({ ears: 'text' }, 'data', mapped, new Set(), text)).toEqual({})
    expect(text.get('data.ears')).toBe(1)
    const list = new Map<string, number>()
    expect(stripUnmapped({ ears: ['text'] }, 'data', mapped, new Set(), list)).toEqual({
      ears: [],
    })
    expect(list.get('data.ears[]')).toBe(1)
  })
})
