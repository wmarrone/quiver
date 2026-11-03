import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { LiveSchema } from '../schema-coverage/liveSchema.js'
import { QuarantineLedger } from './ledger.js'
import { scanBadValues } from './scan.js'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return {
    semantic_role: 'operational_metadata',
    identifies: 'none',
    notes: 'fixture',
    ...partial,
  }
}

const schema: LiveSchema = {
  columns: [
    {
      table: 'visit',
      column: 'starts_at',
      dataType: 'datetime',
      columnType: 'datetime',
      characterMaximumLength: null,
      extra: '',
      nullable: true,
      columnKey: '',
    },
    {
      table: 'visit',
      column: 'ends_at',
      dataType: 'timestamp',
      columnType: 'timestamp',
      characterMaximumLength: null,
      extra: '',
      nullable: true,
      columnKey: '',
    },
    {
      table: 'visit',
      column: 'kept_at',
      dataType: 'datetime',
      columnType: 'datetime',
      characterMaximumLength: null,
      extra: '',
      nullable: true,
      columnKey: '',
    },
    {
      table: 'visit',
      column: 'gone_at',
      dataType: 'datetime',
      columnType: 'datetime',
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

describe('bad value scan', () => {
  it('counts a bad date, a bad time, and a non-text json leaf, and lists a clean column', async () => {
    const rows: Record<string, unknown[]> = {
      patient: [
        { id: '1', value: '0000-00-00' },
        { id: '2', value: '1980-05-02' },
        { id: '8', value: new Date('1936-06-01T00:00:00Z') },
        { id: '10', value: new Date(Number.NaN) },
        { id: null },
      ],
      visit: [{ id: '3', value: 'not-a-time' }],
      measure: [
        {
          id: '4',
          value: {
            description: 99,
            curves: [{ points: [{ frequencyHz: 1000, inputDb: 40, levelDb: 1, outputDb: 2 }] }],
          },
        },
        { id: '5', value: 'kept' },
        { id: '9', value: { nested: 1, description: 'plain words' } },
        { id: '12', value: '{"description":2,"inputDb":3}' },
        { id: '13', value: { description: 'plain words' } },
      ],
      clean_time: [{ id: '6', value: '2020-01-02 03:04:05' }],
      clean_json: [{ id: '7', value: 'text' }],
    }
    const result = await scanBadValues({
      pepper: 'pepper-fixture-value',
      schema,
      entries: [
        entry({
          table: 'patient',
          column: 'date_of_birth',
          action: 'keep',
          generalize: 'dob_month_cap90',
        }),
        entry({ table: 'visit', column: 'starts_at', action: 'scrub_fake', fake_format: 'opaque' }),
        entry({ table: 'visit', column: 'ends_at', action: 'scrub_fake', fake_format: 'opaque' }),
        entry({ table: 'visit', column: 'kept_at', action: 'keep' }),
        entry({ table: 'visit', column: 'gone_at', action: 'delete_rows' }),
        entry({
          table: 'measure',
          path: 'data.description',
          action: 'scrub_fake',
          fake_format: 'free_text',
        }),
        entry({
          table: 'measure',
          path: 'data.description',
          action: 'scrub_fake',
          fake_format: 'free_text',
        }),
        entry({
          table: 'note',
          path: 'body.text',
          action: 'scrub_fake',
          fake_format: 'free_text',
        }),
        entry({ table: 'ignored', column: 'note', action: 'keep' }),
        entry({ table: 'patient', action: 'keep', generalize: 'dob_month_cap90' }),
        entry({
          table: 'person',
          column: 'born',
          action: 'keep',
          generalize: 'dob_month_cap90',
        }),
      ],
      conn: {
        query: async (sql) => {
          if (sql.includes('COUNT(*)')) return [{ n: 4 }]
          if (sql.includes('FROM `patient`')) return rows.patient ?? []
          if (sql.includes('FROM `person`')) return [{ id: '11', value: '1980-05-02' }]
          if (sql.includes('ends_at')) return rows.clean_time ?? []
          if (sql.includes('starts_at')) return rows.visit ?? []
          if (sql.includes('FROM `measure`')) return rows.measure ?? []
          if (sql.includes('FROM `note`')) return rows.clean_json ?? []
          return []
        },
      },
    })
    expect(
      result.columns.some((column) => column.table === 'measure' && column.rows_affected === 2),
    ).toBe(true)
    expect(result.columns.some((column) => column.action === 'json_key_dropped')).toBe(false)
    expect(result.columns.some((column) => column.rows_affected === 0)).toBe(true)
    expect(result.columns.some((column) => column.reason_code === 'datetime_unreadable')).toBe(true)
    expect(
      result.columns.some(
        (column) => column.action === 'blanked_to_null' && column.column === 'data',
      ),
    ).toBe(true)
    expect(result.hashes.length).toBeGreaterThan(0)
    expect(result.scanMs).toBeGreaterThanOrEqual(0)
    expect(JSON.stringify(result.columns)).not.toContain('0000-00-00')
  })

  it('ignores a row that has no id', async () => {
    const ledger = new QuarantineLedger()
    const result = await scanBadValues({
      pepper: 'pepper-fixture-value',
      ledger,
      schema: { columns: [], indexes: [], foreignKeys: [], triggers: [] },
      entries: [
        entry({
          table: 'patient',
          column: 'date_of_birth',
          action: 'keep',
          generalize: 'dob_month_cap90',
        }),
      ],
      conn: {
        query: async (sql) =>
          sql.includes('COUNT(*)') ? [{ n: 'nope' }] : ['not-a-row', { value: 'x' }],
      },
    })
    expect(result.columns[0]?.rows_affected).toBe(0)
    expect(result.highShare).toEqual([])
  })

  it('does not create a helper table or write a bad value', () => {
    const root = dirname(fileURLToPath(import.meta.url))
    const sources = ['scan.ts', 'classBScan.ts', join(root, '../transform/applyColumnWrites.ts')]
      .map((name) => readFileSync(name.startsWith('/') ? name : join(root, name), 'utf8'))
      .join('\n')
    expect(sources).not.toContain('CREATE TABLE')
    expect(sources).not.toContain('_sanitize_bad')
  })

  it('pages the column and notes a numeric child and a json date of birth', async () => {
    const page = Array.from({ length: 500 }, (_, index) => ({ id: String(index + 1), value: null }))
    page[0] = { id: '1', value: { bag: { n: 'nope' }, born: '0000-00-00' } as never }
    let calls = 0
    const result = await scanBadValues({
      pepper: 'pepper-fixture-value',
      schema: { columns: [], indexes: [], foreignKeys: [], triggers: [] },
      entries: [
        entry({ table: 'snap', path: 'data.bag', action: 'keep', shape: 'numeric_object' }),
        entry({
          table: 'snap',
          path: 'data.born',
          action: 'keep',
          generalize: 'dob_month_cap90',
        }),
      ],
      conn: {
        query: async (sql) => {
          if (sql.includes('COUNT')) return [{ n: 1 }]
          calls += 1
          return calls === 1 ? page : [{ id: '501', value: { bag: { n: 1 }, born: '1980-01-02' } }]
        },
      },
    })
    expect(calls).toBe(2)
    expect(
      result.columns.some(
        (column) => column.column === 'data' && column.action === 'json_key_dropped',
      ),
    ).toBe(true)
    expect(
      result.columns.some(
        (column) => column.column === 'data' && column.reason_code === 'dob_unreadable',
      ),
    ).toBe(true)
    expect(JSON.stringify(result.columns)).not.toContain('0000-00-00')
  })
})
