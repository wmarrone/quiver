import { describe, expect, it } from 'vitest'
import type { SqlConn } from '../sqlConn.js'
import { applyDevOperator } from './devOperator.js'

function conn(rowsFor: (sql: string) => unknown[]): SqlConn & { sql: string[] } {
  const sql: string[] = []
  return {
    sql,
    host: '127.0.0.1',
    async query(text: string) {
      sql.push(text)
      return rowsFor(text)
    },
  }
}

const user = [{ id: 1, org_id: 1 }]

describe('dev operator', () => {
  it('refuses an impersonation domain before it reads a user', async () => {
    const db = conn(() => [])
    await expect(applyDevOperator(db, 'person@example.com')).rejects.toThrow(/example.com/)
    await expect(applyDevOperator(db, 'person@clinic.example.com')).rejects.toThrow(/example.com/)
    await expect(applyDevOperator(db, 'person')).rejects.toThrow(/example.com/)
    await expect(applyDevOperator(db, 'person@')).rejects.toThrow(/example.com/)
    expect(db.sql).toEqual([])
  })

  it('stops when another org owns the email domain', async () => {
    const db = conn((sql) => {
      if (sql.includes('FROM user u')) return user
      if (sql.includes('WHERE domain')) return [{ id: 4, org_id: 2 }]
      return []
    })
    await expect(applyDevOperator(db, 'person@taken.example.net')).rejects.toThrow(/another org/)
  })

  it('stops when the platform org has no active auth domain', async () => {
    const db = conn((sql) => (sql.includes('FROM user u') ? user : []))
    await expect(applyDevOperator(db, 'person@new.example.net')).rejects.toThrow(
      /no active auth domain/,
    )
  })

  it('inserts an admin membership and reuses a platform-owned domain', async () => {
    const db = conn((sql) => {
      if (sql.includes('FROM user u')) return user
      if (sql.includes('WHERE domain')) return [{ id: 5, org_id: 1 }]
      if (sql.includes('user_org_membership') && sql.startsWith('SELECT')) return []
      return []
    })
    await applyDevOperator(db, 'person@mine.example.net')
    expect(db.sql.some((sql) => sql.includes('INSERT INTO user_org_membership'))).toBe(true)
    expect(db.sql.some((sql) => sql.includes('cognito_native'))).toBe(true)
    const existing = conn((sql) => {
      if (sql.includes('FROM user u')) return user
      if (sql.includes('WHERE domain')) return []
      if (sql.includes('FROM auth_domain')) return [{ id: 3 }]
      if (sql.includes('user_org_membership') && sql.startsWith('SELECT')) return [{ user_id: 1 }]
      return []
    })
    await applyDevOperator(existing, 'person@fresh.example.net')
    expect(existing.sql.some((sql) => sql.startsWith('UPDATE user_org_membership'))).toBe(true)
  })
})
