import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { connectMysql, type ClosableConn } from '../connectMysql.js'
import { classifyDatetime } from './classify.js'
import { unreadableDatetimeSql } from './datetimePrecheck.js'

const VALUES: readonly (string | null)[] = [
  '0000-00-00 00:00:00',
  '2020-00-10 00:00:00',
  '2020-10-00 00:00:00',
  '0000-01-01 00:00:00',
  '0001-01-01 00:00:00',
  '1000-01-01 00:00:00',
  '2024-02-29 12:00:00.500000',
  '2020-02-31 00:00:00',
  '9999-12-31 23:59:59',
  null,
]

describe('unreadable datetime pre-check on MySQL', () => {
  let conn: ClosableConn

  beforeAll(async () => {
    conn = await connectMysql({
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '3306'),
      user: process.env.DB_USER ?? 'root',
      password: process.env.DB_PASSWORD ?? 'root',
      database: process.env.DB_NAME ?? 'quiver_sanitize',
    })
    await conn.query('DROP TABLE IF EXISTS `dt_probe`')
    await conn.query(
      'CREATE TABLE `dt_probe` (id INT PRIMARY KEY, a DATETIME(6) NULL, b TIMESTAMP(6) NULL)',
    )
    // Zero parts and invalid days are only storable with a permissive session.
    await conn.query("SET SESSION sql_mode = 'ALLOW_INVALID_DATES,NO_ENGINE_SUBSTITUTION'")
    for (const [index, value] of VALUES.entries()) {
      const stamp = value === null ? null : value
      await conn.query('INSERT INTO `dt_probe` (id, a, b) VALUES (?, ?, ?)', [
        index + 1,
        stamp,
        stamp,
      ])
    }
  })

  afterAll(async () => {
    await conn.query('DROP TABLE IF EXISTS `dt_probe`')
    await conn.close()
  })

  for (const column of ['a', 'b']) {
    it(`selects every row the classifier calls unreadable (${column})`, async () => {
      const [rows] = await conn.query(`SELECT id, \`${column}\` AS value FROM dt_probe ORDER BY id`)
      const unreadable = (rows as { id: number; value: unknown }[])
        .filter((row) => classifyDatetime(row.value) !== null)
        .map((row) => row.id)
      const [picked] = await conn.query(
        `SELECT id FROM dt_probe WHERE ${unreadableDatetimeSql(`\`${column}\``)} ORDER BY id`,
      )
      const selected = (picked as { id: number }[]).map((row) => row.id)
      expect(unreadable.length).toBeGreaterThan(0)
      for (const id of unreadable) expect(selected).toContain(id)
      // A NULL value is never selected.
      expect(selected).not.toContain(VALUES.length)
    })
  }
})
