import {
  CONSENT_APPEND_ONLY_TABLES,
  consentDeleteTriggerSql,
  consentUpdateTriggerSql,
} from '@quiver/types/consent-append-only'
import { describe, expect, it } from 'vitest'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { editAppendOnlyConsent } from './consentTriggers.js'

function scripted(steps: unknown[][]): SqlConn & { sql: string[] } {
  const sql: string[] = []
  return {
    sql,
    async query(text: string) {
      sql.push(text)
      const next = steps.shift()
      if (next instanceof Error) throw next
      return [next ?? [], []]
    },
  }
}

const watermark = [{ run_id: 'run' }]

describe('consent trigger unlock', () => {
  it('drops ten triggers, edits, and recreates the shared bodies', async () => {
    const conn = scripted([watermark])
    await editAppendOnlyConsent(conn, 'run', async () => {
      await conn.query('UPDATE `consent_decision` SET `ip` = ?', ['192.0.2.1'])
    })
    const drops = conn.sql.filter((sql) => sql.startsWith('DROP TRIGGER IF EXISTS'))
    const creates = conn.sql.filter((sql) => sql.startsWith('CREATE TRIGGER'))
    expect(drops).toHaveLength(10)
    expect(creates).toHaveLength(10)
    for (const table of CONSENT_APPEND_ONLY_TABLES) {
      expect(creates).toContain(consentUpdateTriggerSql(table))
      expect(creates).toContain(consentDeleteTriggerSql(table))
    }
    const updateAt = conn.sql.findIndex((sql) => sql.includes('UPDATE `consent_decision`'))
    const firstCreate = conn.sql.findIndex((sql) => sql.startsWith('CREATE TRIGGER'))
    expect(updateAt).toBeGreaterThan(drops.length)
    expect(firstCreate).toBeGreaterThan(updateAt)
  })

  it('relocks and still fails when the edit throws', async () => {
    const conn = scripted([watermark])
    await expect(
      editAppendOnlyConsent(conn, 'run', async () => {
        throw new Error('remap failed')
      }),
    ).rejects.toThrow(/remap failed/)
    expect(conn.sql.filter((sql) => sql.startsWith('CREATE TRIGGER'))).toHaveLength(10)
  })

  it('fails the run when the triggers cannot be restored', async () => {
    const conn = scripted([watermark])
    const original = conn.query.bind(conn)
    conn.query = async (text: string) => {
      if (text.startsWith('CREATE TRIGGER')) throw new Error('create failed')
      return original(text)
    }
    await expect(editAppendOnlyConsent(conn, 'run', async () => undefined)).rejects.toThrow(
      /create failed/,
    )
  })

  it('fails when the edit and the restore both fail', async () => {
    const conn = scripted([watermark])
    const original = conn.query.bind(conn)
    conn.query = async (text: string) => {
      if (text.startsWith('CREATE TRIGGER')) throw 'down'
      return original(text)
    }
    await expect(
      editAppendOnlyConsent(conn, 'run', async () => {
        throw new Error('remap failed')
      }),
    ).rejects.toThrow(/consent triggers were not restored: consent edit failed/)
  })

  it('refuses the edit when the watermark is missing', async () => {
    const conn = scripted([[]])
    await expect(editAppendOnlyConsent(conn, 'run', async () => undefined)).rejects.toThrow(
      /watermark missing/,
    )
    expect(conn.sql.some((sql) => sql.startsWith('DROP TRIGGER'))).toBe(false)
  })
})
