import { describe, expect, it } from 'vitest'
import { runWithLedger } from '../badValues/currentLedger.js'
import { QuarantineLedger } from '../badValues/ledger.js'
import type { MapEntry } from '../map/mapSchema.js'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { matchesFakeFormat } from '../smoke/fakeFormatRegex.js'
import { assertPathActions } from '../smoke/pathSmoke.js'
import type { SqlConn as AppConn } from '../sqlConn.js'
import { caseWrites, isCount, isTransactionStatement } from '../testSetup/pagedSql.js'
import { SUBSCALE_SQL, applyJsonWrites } from './applyJsonWrites.js'

const note = 'fixture'
function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'free_text', identifies: 'patient', notes: note, ...partial }
}

function script(pages: unknown[][]) {
  const updates: unknown[] = []
  let reads = 0
  const conn: SqlConn = {
    async query(sql: string, params?: unknown[]) {
      if (sql.includes('_sanitize_clone_watermark')) return [[{ run_id: 'run' }], []]
      if (sql.includes('workflow_definition')) {
        return [
          [
            {
              id: '4',
              schema: JSON.stringify({ scoring: [{ subscales: [{ name: 'physical' }] }] }),
            },
          ],
          [],
        ]
      }
      if (isTransactionStatement(sql)) return [[], []]
      if (isCount(sql)) return [[{ n: pages[reads]?.length ?? 0 }], []]
      if (sql.startsWith('SELECT')) return [pages[reads++] ?? [], []]
      for (const write of caseWrites(sql, params) ?? []) updates.push(write.value)
      return [[], []]
    },
  }
  return { conn, updates }
}

describe('json path writes', () => {
  it('quotes the schema alias because SCHEMA is reserved in MySQL', () => {
    expect(SUBSCALE_SQL).toContain('CAST(d.`schema` AS CHAR) AS `schema`')
  })

  it('scrubs path leaves and nulls a secrets path', async () => {
    const doc = {
      description: 'Jane Doe',
      payload: { fit: true },
      device: { serialNumber: 'SN-100' },
      open: { note: '1234567' },
    }
    const { conn, updates } = script([[{ id: '4', doc }]])
    await applyJsonWrites(
      conn,
      [
        entry({
          table: 'cdr_patient_measure',
          path: 'data.description',
          action: 'scrub_fake',
          fake_format: 'free_text',
        }),
        entry({
          table: 'cdr_patient_measure',
          path: 'data.device.serialNumber',
          action: 'scrub_fake',
          fake_format: 'serial',
        }),
        entry({ table: 'cdr_patient_measure', path: 'data.payload', action: 'secrets_null' }),
        entry({
          table: 'cdr_patient_measure',
          path: 'data.open',
          action: 'keep',
          guard: 'open_map_scalars_or_short_codes',
        }),
      ],
      'appendix-test-pepper',
      new Date('2026-10-28T00:00:00Z'),
      'run',
    )
    const written = JSON.parse(String(updates[0])) as {
      description: string
      payload: unknown
      device: { serialNumber: string }
      open: { note: unknown }
    }
    expect(written.description).not.toBe('Jane Doe')
    expect(matchesFakeFormat('free_text', written.description)).toBe(true)
    expect(written.device.serialNumber).not.toBe('SN-100')
    expect(matchesFakeFormat('serial', written.device.serialNumber)).toBe(true)
    expect(written.payload).toBeNull()
    expect(written.open).toEqual({ note: null })
  })

  it('keeps subscale names from the questionnaire definition', async () => {
    const doc = [{ subscales: { physical: 1, phone: 2 } }]
    const { conn, updates } = script([[{ id: '4', doc }]])
    await applyJsonWrites(
      conn,
      [
        entry({
          table: 'workflow_response',
          path: 'scores[].subscales',
          action: 'keep',
          guard: 'subscales_number_map',
        }),
      ],
      'appendix-test-pepper',
      new Date('2026-10-28T00:00:00Z'),
      'run',
    )
    const written = JSON.parse(String(updates[0])) as { subscales: Record<string, number> }[]
    expect(written[0]?.subscales).toEqual({ physical: 1 })
  })

  it('writes every JSON type back as JSON and still throws on malformed text', async () => {
    const { conn, updates } = script([
      [
        { id: '1', doc: '"https://example.test"' },
        { id: '2', doc: '7' },
        { id: '3', doc: 'true' },
        { id: '4', doc: 'null' },
        { id: '5', doc: '{"label":"kept","drop":"secret"}' },
        { id: '6', doc: '[1,"two",false,null]' },
      ],
    ])
    await applyJsonWrites(
      conn,
      [entry({ table: 'json_cell', path: 'payload.drop', action: 'secrets_null' })],
      'appendix-test-pepper',
      new Date('2026-10-28T00:00:00Z'),
      'run',
    )
    // Only the document the rule changed is written. Scalars and arrays it leaves alone are skipped.
    expect(updates).toEqual(['{"label":"kept","drop":null}'])
    const malformed = script([[{ id: '1', doc: 'https://example.test' }]])
    await expect(
      applyJsonWrites(
        malformed.conn,
        [entry({ table: 'json_cell', path: 'payload.drop', action: 'secrets_null' })],
        'appendix-test-pepper',
        new Date('2026-10-28T00:00:00Z'),
        'run',
      ),
    ).rejects.toThrow(/unparseable json json_cell\.payload/)
  })

  it('applies a path that matches the document shape', async () => {
    const array = script([[{ id: '1', doc: '[1,"two"]' }]])
    await applyJsonWrites(
      array.conn,
      [entry({ table: 'json_cell', path: 'payload[]', action: 'secrets_null' })],
      'appendix-test-pepper',
      new Date('2026-10-28T00:00:00Z'),
      'run',
    )
    expect(array.updates).toEqual(['[null,null]'])
    const whole = script([[{ id: '1', doc: '"https://example.test"' }]])
    await applyJsonWrites(
      whole.conn,
      [entry({ table: 'json_cell', path: 'payload', action: 'secrets_null' })],
      'appendix-test-pepper',
      new Date('2026-10-28T00:00:00Z'),
      'run',
    )
    expect(whole.updates).toEqual(['null'])
  })

  it('writes a numeric object back and rejects a non-numeric child', async () => {
    const text = '{"monthKeys":["2026-1"],"n":1,"series":[2,3]}'
    const { conn, updates } = script([[{ id: '1', doc: text }]])
    const rules = [
      entry({ table: 'snap', path: 'primitives', action: 'keep', shape: 'numeric_object' }),
      entry({ table: 'snap', path: 'primitives.monthKeys[]', action: 'keep' }),
    ]
    await applyJsonWrites(
      conn,
      rules,
      'appendix-test-pepper',
      new Date('2026-10-28T00:00:00Z'),
      'run',
    )
    expect(updates).toEqual([])
    const bad = script([[{ id: '1', doc: '{"n":"not-a-count"}' }]])
    const ledger = new QuarantineLedger()
    await runWithLedger(ledger, 'appendix-test-pepper', () =>
      applyJsonWrites(
        bad.conn,
        rules,
        'appendix-test-pepper',
        new Date('2026-10-28T00:00:00Z'),
        'run',
      ),
    )
    expect(
      bad.updates.some((value) => typeof value === 'string' && value.includes('not-a-count')),
    ).toBe(false)
    const noted = ledger.columns().find((column) => column.action === 'json_key_dropped')
    expect(noted?.column).toBe('primitives')
    expect(noted?.rows_affected).toBe(1)
    expect(JSON.stringify(ledger.columns())).not.toContain('not-a-count')
    const missing = script([[{ id: '1', doc: '{"other":1}' }]])
    await applyJsonWrites(
      missing.conn,
      [entry({ table: 'snap', path: 'doc.bag', action: 'keep', shape: 'numeric_object' })],
      'appendix-test-pepper',
      new Date('2026-10-28T00:00:00Z'),
      'run',
    )
    expect(missing.updates).toEqual([])
    const safe = script([[{ id: '1', doc: '{"revenueCents":"nope"}' }]])
    const safeLedger = new QuarantineLedger()
    await runWithLedger(safeLedger, 'appendix-test-pepper', () =>
      applyJsonWrites(
        safe.conn,
        [
          entry({ table: 'snap', action: 'keep', class: 'safe' }),
          entry({ table: 'snap', path: 'primitives', action: 'keep', shape: 'numeric_object' }),
        ],
        'appendix-test-pepper',
        new Date('2026-10-28T00:00:00Z'),
        'run',
      ),
    )
    expect(safe.updates.some((value) => String(value).includes('nope'))).toBe(false)
    expect(safeLedger.columns().some((column) => column.action === 'json_key_dropped')).toBe(true)
  })

  it('blanks a scrub leaf that is not text and keeps the key', async () => {
    const { conn, updates } = script([[{ id: '4', doc: { description: 99 } }]])
    await applyJsonWrites(
      conn,
      [
        entry({
          table: 'cdr_patient_measure',
          path: 'data.description',
          action: 'scrub_fake',
          fake_format: 'free_text',
        }),
      ],
      'appendix-test-pepper',
      new Date('2026-10-28T00:00:00Z'),
      'run',
    )
    expect(updates.join('\n')).toContain('null')
    expect(updates.join('\n')).not.toContain('99')
  })

  it('sets unparseable reference_ids_json to SQL NULL and still rejects other junk', async () => {
    const writes: { table: string; value: unknown }[] = []
    let reads = 0
    const pages = [[{ id: '4', doc: 'not-json' }]]
    const conn: SqlConn = {
      async query(sql: string, params?: unknown[]) {
        if (sql.includes('_sanitize_clone_watermark')) return [[{ run_id: 'run' }], []]
        if (isTransactionStatement(sql)) return [[], []]
        if (isCount(sql)) return [[{ n: pages[reads]?.length ?? 0 }], []]
        if (sql.startsWith('SELECT')) return [pages[reads++] ?? [], []]
        const table = /^UPDATE `([^`]+)`/.exec(sql)?.[1] ?? sql
        for (const write of caseWrites(sql, params) ?? [])
          writes.push({ table, value: write.value })
        return [[], []]
      },
    }
    await applyJsonWrites(
      conn,
      [
        entry({
          table: 'noah_es_event',
          path: 'reference_ids_json[].resourceId',
          action: 'scrub_fake',
          fake_format: 'opaque',
        }),
      ],
      'appendix-test-pepper',
      new Date('2026-10-28T00:00:00Z'),
      'run',
    )
    expect(writes).toEqual([{ table: 'noah_es_event', value: null }])
    const other = script([[{ id: '9', doc: 'not-json' }]])
    await expect(
      applyJsonWrites(
        other.conn,
        [
          entry({
            table: 'cdr_patient_measure',
            path: 'data.description',
            action: 'scrub_fake',
            fake_format: 'free_text',
          }),
        ],
        'appendix-test-pepper',
        new Date('2026-10-28T00:00:00Z'),
        'run',
      ),
    ).rejects.toThrow(/unparseable json cdr_patient_measure\.data/)
  })
})

describe('path smoke', () => {
  it('fails a scrub path that still holds the original text', async () => {
    const conn: AppConn = {
      host: '127.0.0.1',
      query: async () => [{ id: '1', doc: { description: 'Jane Doe' } }],
    }
    const entries = [
      entry({
        table: 'cdr_patient_measure',
        path: 'data.description',
        action: 'scrub_fake',
        fake_format: 'free_text',
      }),
    ]
    const failed = assertPathActions(conn, entries)
    await expect(failed).rejects.toThrow(
      /^smoke fail cdr_patient_measure\.data\.description count=1$/,
    )
  })
})

describe('json path generalize', () => {
  it('generalizes a date and a zip, and keeps null and empty scrub leaves', async () => {
    const doc = { dob: '1990-06-15', zip: '43215', blank: '', missing: null }
    const { conn, updates } = script([[{ id: '4', doc }]])
    await applyJsonWrites(
      conn,
      [
        entry({
          table: 'patient',
          path: 'data.dob',
          action: 'keep',
          generalize: 'dob_month_cap90',
        }),
        entry({ table: 'patient', path: 'data.zip', action: 'keep', generalize: 'zip3_min_pop' }),
        entry({
          table: 'patient',
          path: 'data.blank',
          action: 'scrub_fake',
          fake_format: 'free_text',
        }),
        entry({
          table: 'patient',
          path: 'data.missing',
          action: 'scrub_fake',
          fake_format: 'free_text',
        }),
      ],
      'appendix-test-pepper',
      new Date('2026-10-28T00:00:00Z'),
      'run',
    )
    const written = JSON.parse(String(updates[0])) as {
      dob: string
      zip: string
      blank: string
      missing: null
    }
    expect(written.dob).toBe('1990-06-01')
    expect(written.zip).toMatch(/^\d{3}$/)
    expect(written.blank).toBe('')
    expect(written.missing).toBeNull()
  })

  it('names the path when the generalize rule is unknown and when the format is missing', async () => {
    const unknown = script([[{ id: '4', doc: { dob: '1936-06-15' } }]])
    await expect(
      applyJsonWrites(
        unknown.conn,
        [
          entry({
            table: 'patient',
            path: 'data.dob',
            action: 'keep',
            generalize: 'other' as 'dob_month_cap90',
          }),
        ],
        'appendix-test-pepper',
        new Date('2026-10-28T00:00:00Z'),
        'run',
      ),
    ).rejects.toThrow(/unknown generalize other patient\.data\.dob/)
    const bare = script([[{ id: '4', doc: { description: 'Jane' } }]])
    await expect(
      applyJsonWrites(
        bare.conn,
        [entry({ table: 'patient', path: 'data.description', action: 'scrub_fake' })],
        'appendix-test-pepper',
        new Date('2026-10-28T00:00:00Z'),
        'run',
      ),
    ).rejects.toThrow(/scrub_fake missing format/)
  })

  it('parses a byte document', async () => {
    const bytes = Buffer.from(JSON.stringify({ description: 'Jane Doe' }))
    const { conn, updates } = script([[{ id: '4', doc: bytes }]])
    await applyJsonWrites(
      conn,
      [
        entry({
          table: 'cdr_patient_measure',
          path: 'data.description',
          action: 'scrub_fake',
          fake_format: 'free_text',
        }),
      ],
      'appendix-test-pepper',
      new Date('2026-10-28T00:00:00Z'),
      'run',
    )
    const written = JSON.parse(String(updates[0])) as { description: string }
    expect(written.description).not.toBe('Jane Doe')
  })

  it('reads another page after a full page', async () => {
    const full = Array.from({ length: 5000 }, (_, index) => ({
      id: String(index + 1),
      doc: { description: '' },
    }))
    let reads = 0
    const pages = [full, []]
    const conn: SqlConn = {
      async query(sql: string) {
        if (sql.includes('_sanitize_clone_watermark')) return [[{ run_id: 'run' }], []]
        if (sql.startsWith('SELECT')) return [pages[reads++] ?? [], []]
        return [[], []]
      },
    }
    await applyJsonWrites(
      conn,
      [
        entry({
          table: 'cdr_patient_measure',
          path: 'data.description',
          action: 'scrub_fake',
          fake_format: 'free_text',
        }),
      ],
      'appendix-test-pepper',
      new Date('2026-10-28T00:00:00Z'),
      'run',
    )
    expect(reads).toBe(2)
  })
})
