import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { deleteRowTables, deleteRows } from './deleteRows.js'
import { dropTriggers } from './dropTriggers.js'
import { assertWatermark, createWatermark } from './watermark.js'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'session_or_token', identifies: 'none', notes: 'fixture', ...partial }
}

function scripted(steps: unknown[][]): SqlConn & { sql: string[] } {
  const sql: string[] = []
  return {
    sql,
    async query(text: string) {
      sql.push(text)
      return [steps.shift() ?? [], []]
    },
  }
}

const entries = [
  entry({ table: 'express_session', action: 'delete_rows' }),
  entry({ table: 'express_session', column: 'sid', action: 'delete_rows' }),
  entry({ table: 'org', column: 'id', action: 'keep' }),
]

describe('delete, triggers, watermark', () => {
  it('deletes only table-level delete_rows tables', () => {
    expect(deleteRowTables(entries)).toEqual(['express_session'])
  })

  it('creates the watermark and refuses a missing run', async () => {
    const created = scripted([[], []])
    const stamp = new Date('2026-03-15T00:00:00.000Z')
    await createWatermark(created, '20261028-abcdef01', 'quiver-sanitize-20261028-abcdef01', stamp)
    expect(created.sql[0]).toContain('_sanitize_clone_watermark')
    expect(created.sql[0]).toContain('VARCHAR(64)')
    expect(created.sql[1]).toContain('INSERT INTO `_sanitize_clone_watermark`')
    await expect(assertWatermark(scripted([[]]), 'missing-run')).rejects.toThrow(
      /watermark missing for run missing-run/,
    )
    await expect(assertWatermark(scripted([[{ run_id: 'run' }]]), 'run')).resolves.toBeUndefined()
  })

  it('drops triggers with IF EXISTS and deletes afterwards', async () => {
    const conn = scripted([
      [{ run_id: 'run' }],
      [
        { trigger_name: 'tr_before_delete', table_name: 'express_session' },
        { trigger_name: 'tr_other', table_name: 'org' },
      ],
      [],
      [{ run_id: 'run' }],
      [],
    ])
    expect(await dropTriggers(conn, entries, 'run')).toBe(1)
    expect(conn.sql.some((sql) => sql.includes('DROP TRIGGER IF EXISTS `tr_before_delete`'))).toBe(
      true,
    )
    expect(conn.sql.some((sql) => sql.includes('tr_other'))).toBe(false)
    await deleteRows(conn, entries, 'run')
    expect(conn.sql.at(-1)).toBe('DELETE FROM `express_session`')
    const quiet = scripted([[{ run_id: 'run' }], []])
    expect(await dropTriggers(quiet, entries, 'run')).toBe(0)
  })

  it('drops a consent evidence trigger on a delete_rows table', async () => {
    const consentEntries = [
      entry({ table: 'consent_decision', action: 'delete_rows' }),
      entry({ table: 'consent_decision', column: 'decision', action: 'delete_rows' }),
    ]
    const conn = scripted([
      [{ run_id: 'run' }],
      [{ trigger_name: 'consent_decision_bd', table_name: 'consent_decision' }],
    ])
    expect(await dropTriggers(conn, consentEntries, 'run')).toBe(1)
    expect(
      conn.sql.some((sql) => sql.includes('DROP TRIGGER IF EXISTS `consent_decision_bd`')),
    ).toBe(true)
    const attestationEntries = [
      entry({ table: 'questionnaire_attestation', action: 'delete_rows' }),
      entry({ table: 'questionnaire_attestation', column: 'typed_name', action: 'delete_rows' }),
    ]
    const attestation = scripted([
      [{ run_id: 'run' }],
      [{ trigger_name: 'questionnaire_attestation_bu', table_name: 'questionnaire_attestation' }],
    ])
    expect(await dropTriggers(attestation, attestationEntries, 'run')).toBe(1)
    expect(
      attestation.sql.some((sql) =>
        sql.includes('DROP TRIGGER IF EXISTS `questionnaire_attestation_bu`'),
      ),
    ).toBe(true)
  })

  it('refuses deletes when the watermark is missing', async () => {
    await expect(deleteRows(scripted([[]]), entries, 'run')).rejects.toThrow(/watermark missing/)
  })
})
