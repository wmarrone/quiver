import { describe, expect, it } from 'vitest'
import { updateColumnPage } from '../sql/batchUpdate.js'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { caseWrites, countedConn, isCount, isTransactionStatement } from './pagedSql.js'

describe('pagedSql', () => {
  it('decodes the writes of a batched CASE update', async () => {
    const seen: { sql: string; params: readonly unknown[] }[] = []
    await updateColumnPage(
      async (sql, params) => {
        seen.push({ sql, params })
      },
      'note',
      'body',
      'id',
      [
        { id: '1', value: 'a' },
        { id: '2', value: null },
      ],
    )
    expect(seen).toHaveLength(1)
    expect(caseWrites(seen[0]!.sql, seen[0]!.params)).toEqual([
      { id: '1', value: 'a' },
      { id: '2', value: null },
    ])
  })

  it('ignores statements that are not a batched CASE update', () => {
    expect(caseWrites('SELECT 1', [])).toBeUndefined()
    expect(
      caseWrites('UPDATE `t` SET `c` = CASE `id` WHEN ? THEN ? END', undefined),
    ).toBeUndefined()
  })

  it('names the transaction and count statements', () => {
    expect(isTransactionStatement('START TRANSACTION')).toBe(true)
    expect(isTransactionStatement(' commit')).toBe(true)
    expect(isTransactionStatement('SELECT 1')).toBe(false)
    expect(isCount('SELECT COUNT(*) AS n FROM `t` WHERE 1=1')).toBe(true)
    expect(isCount('SELECT 1')).toBe(false)
  })

  it('answers a COUNT from the first page the mock returns for the same column', async () => {
    const seen: string[] = []
    const inner: SqlConn = {
      async query(sql: string): Promise<[unknown, unknown]> {
        seen.push(sql)
        if (sql.includes('`scope_key`')) return [[{ id: 1 }, { id: 2 }], []]
        return [[], []]
      },
    }
    const conn = countedConn(inner, { extra: { doc: ', `kind` AS kind' } })
    expect(
      await conn.query(
        'SELECT COUNT(*) AS n FROM `vcp_plan_unit` WHERE 1=1 /* composite_remap vcp_plan_unit.scope_key */',
      ),
    ).toEqual([[{ n: 2 }], []])
    expect(
      await conn.query('SELECT COUNT(*) AS n FROM `other` WHERE 1=1 /* json_writes other.doc */'),
    ).toEqual([[{ n: 0 }], []])
    expect(seen.at(-1)).toContain('`kind` AS kind')
    expect(await conn.query('START TRANSACTION')).toEqual([[], []])
    expect(seen.some((sql) => sql.startsWith('START'))).toBe(false)
    await conn.query('SELECT 1')
    expect(seen.at(-1)).toBe('SELECT 1')
  })
})
