import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { SqlConn } from '../sqlConn.js'
import { assertPathActions } from './pathSmoke.js'

const note = 'fixture note for a path smoke case'
function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'free_text', identifies: 'patient', notes: note, ...partial }
}

function connOf(rows: unknown[]): SqlConn {
  return {
    host: '127.0.0.1',
    query: async (sql) => {
      if (sql.includes('workflow_definition')) {
        return [{ id: '4', schema: { scoring: [{ subscales: [{ name: 'physical' }] }] } }]
      }
      return rows
    },
  }
}

describe('path smoke branches', () => {
  it('returns when nothing has a path write', async () => {
    await assertPathActions(connOf([]), [entry({ table: 't', action: 'keep' })])
  })

  it('accepts a null secret, an empty scrub, and a value that already matches', async () => {
    await assertPathActions(
      connOf([{ id: '1', doc: { secret: null, description: '', code: 'abcdef12' } }]),
      [
        entry({ table: 't', path: 'doc.secret', action: 'secrets_null' }),
        entry({
          table: 't',
          path: 'doc.description',
          action: 'scrub_fake',
          fake_format: 'free_text',
        }),
        entry({ table: 't', path: 'doc.code', action: 'scrub_fake', fake_format: 'opaque' }),
      ],
    )
  })

  it('fails a non-string scrub, a missing format, and a secret that is still set', async () => {
    await expect(
      assertPathActions(connOf([{ id: '1', doc: { description: 1 } }]), [
        entry({
          table: 't',
          path: 'doc.description',
          action: 'scrub_fake',
          fake_format: 'free_text',
        }),
      ]),
    ).rejects.toThrow(/count=1/)
    await expect(
      assertPathActions(connOf([{ id: '1', doc: { description: 'Jane' } }]), [
        entry({ table: 't', path: 'doc.description', action: 'scrub_fake' }),
      ]),
    ).rejects.toThrow(/count=1/)
    await expect(
      assertPathActions(connOf([{ id: '1', doc: { secret: 'still-here' } }]), [
        entry({ table: 't', path: 'doc.secret', action: 'secrets_null' }),
      ]),
    ).rejects.toThrow(/doc\.secret/)
  })

  it('accepts a guard that is already applied and a parsed JSON document', async () => {
    await assertPathActions(connOf([{ id: '1', doc: { line: 'ok' } }]), [
      entry({ table: 't', path: 'doc.line', action: 'keep', guard: 'redact_error_line_200' }),
    ])
    await assertPathActions(connOf([{ id: '1', doc: '{"line":"ok"}' }]), [
      entry({ table: 't', path: 'doc.line', action: 'keep', guard: 'redact_error_line_200' }),
    ])
  })

  it('reads subscale keys and still checks a row with no id', async () => {
    await expect(
      assertPathActions(connOf([{ id: '4', doc: { subscales: { physical: 1, phone: 2 } } }]), [
        entry({
          table: 'workflow_response',
          path: 'doc.subscales',
          action: 'keep',
          guard: 'subscales_number_map',
        }),
      ]),
    ).rejects.toThrow(/count=1/)
    await assertPathActions(connOf([{ doc: { line: 'ok' } }]), [
      entry({ table: 't', path: 'doc.line', action: 'keep', guard: 'redact_error_line_200' }),
    ])
  })

  it('leaves a generalize path alone', async () => {
    await assertPathActions(connOf([{ id: '1', doc: { dob: '1936-06-15' } }]), [
      entry({ table: 't', path: 'doc.dob', action: 'keep', generalize: 'dob_month_cap90' }),
    ])
  })
})
