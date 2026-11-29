import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { connectMysql, type ClosableConn } from '../connectMysql.js'
import { applyMinCount5OrFake } from './guardFrequency.js'
import { replaceRareInSql } from './rareValues.js'

const pepper = 'appendix-test-pepper'
const FIVE = Array.from({ length: 5 }, () => 'Common')
// A utf8mb4_unicode_ci column treats every row of each trio below as one value. Code does not.
const VALUES: (string | null)[] = [
  ...FIVE,
  'common',
  'x',
  'x ',
  '',
  ' ',
  'cafe',
  'café',
  'ABC',
  'abc',
  'Ünïcode ✓',
  null,
  null,
]

describe('minimum-count guard in SQL', () => {
  let conn: ClosableConn

  beforeAll(async () => {
    conn = await connectMysql({
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '3306'),
      user: process.env.DB_USER ?? 'root',
      password: process.env.DB_PASSWORD ?? 'root',
      database: process.env.DB_NAME ?? 'quiver_sanitize',
    })
    await conn.query('DROP TABLE IF EXISTS `rare_probe`')
    await conn.query(
      'CREATE TABLE `rare_probe` (id INT PRIMARY KEY, v VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL)',
    )
    for (const [index, value] of VALUES.entries()) {
      await conn.query('INSERT INTO `rare_probe` (id, v) VALUES (?, ?)', [index + 1, value])
    }
  })

  afterAll(async () => {
    await conn.query('DROP TABLE IF EXISTS `rare_probe`')
    await conn.close()
  })

  it('premise: utf8mb4_bin pads, so it would count x and x-space as one value', async () => {
    const [padded] = await conn.query(
      "SELECT COUNT(*) AS n FROM `rare_probe` WHERE v COLLATE utf8mb4_bin = 'x'",
    )
    const [exact] = await conn.query(
      "SELECT COUNT(*) AS n FROM `rare_probe` WHERE v COLLATE utf8mb4_0900_bin = 'x'",
    )
    expect((padded as { n: number }[])[0]?.n).toBe(2)
    expect((exact as { n: number }[])[0]?.n).toBe(1)
  })

  it('writes the same values the TypeScript function produces, row for row', async () => {
    const expected = applyMinCount5OrFake({
      pepper,
      table: 'rare_probe',
      column: 'v',
      maxLength: 64,
      unique: false,
      values: VALUES,
    })
    await replaceRareInSql(conn, { table: 'rare_probe', column: 'v', pepper, maxLength: 64 })
    const [rows] = await conn.query('SELECT id, v FROM `rare_probe` ORDER BY id')
    const stored = (rows as { id: number; v: string | null }[]).map((row) => row.v)
    expect(stored).toEqual(expected)
    // Sanity: the common value stayed, 'x' and 'x ' were each faked on their own.
    expect(stored.slice(0, 5)).toEqual(FIVE)
    expect(stored[6]).not.toBe('x')
    expect(stored[7]).not.toBe('x ')
    expect(stored[6]).not.toBe(stored[7])
  })
})
