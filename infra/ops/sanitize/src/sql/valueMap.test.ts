import { describe, expect, it } from 'vitest'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { distinctValues, replaceValues, VALUEMAP_BATCH } from './valueMap.js'

function recorder(rows: unknown[] = []): { conn: SqlConn; sql: string[]; params: unknown[][] } {
  const sql: string[] = []
  const params: unknown[][] = []
  const conn: SqlConn = {
    async query(statement: string, bound: unknown[] = []) {
      sql.push(statement)
      params.push(bound)
      return [rows, []]
    },
  }
  return { conn, sql, params }
}

const target = { table: 'cdr_patient', column: 'city' }

describe('value map', () => {
  it('reads the distinct values as text, with the having clause when given', async () => {
    const { conn, sql } = recorder([{ value: 'Reno' }, { value: 12 }])
    expect(await distinctValues(conn, target, 'HAVING COUNT(*) < 5')).toEqual(['Reno', '12'])
    expect(sql[0]).toContain('GROUP BY CAST(`city` AS CHAR CHARACTER SET utf8mb4)')
    expect(sql[0]).toContain('HAVING COUNT(*) < 5')
    const plain = recorder([])
    expect(await distinctValues(plain.conn, target)).toEqual([])
    expect(plain.sql[0]).not.toContain('HAVING')
  })

  it('writes nothing past the delete when there are no pairs', async () => {
    const { conn, sql } = recorder()
    await replaceValues(conn, target, [])
    expect(sql).toHaveLength(2)
    expect(sql[1]).toMatch(/^DELETE FROM `_sanitize_valuemap`/)
  })

  it('loads the pairs inside one transaction, in batches, and applies one join', async () => {
    const pairs = Array.from(
      { length: VALUEMAP_BATCH + 1 },
      (_, index) => [`old${index}`, `new${index}`] as const,
    )
    const { conn, sql, params } = recorder()
    await replaceValues(conn, target, pairs)
    const inserts = sql.filter((statement) =>
      statement.startsWith('INSERT INTO `_sanitize_valuemap`'),
    )
    expect(inserts).toHaveLength(2)
    expect(params[sql.indexOf(inserts[0] as string)]).toHaveLength(VALUEMAP_BATCH * 4)
    const begin = sql.indexOf('START TRANSACTION')
    const commit = sql.indexOf('COMMIT')
    expect(begin).toBeGreaterThan(
      sql.findIndex((statement) => statement.startsWith('CREATE TABLE')),
    )
    expect(commit).toBeGreaterThan(sql.lastIndexOf(inserts[1] as string))
    expect(sql.at(-1)).toMatch(/^UPDATE `cdr_patient` AS c JOIN `_sanitize_valuemap`/)
    expect(sql.filter((statement) => statement.startsWith('UPDATE'))).toHaveLength(1)
  })
})
