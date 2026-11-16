import mysql, { type Connection } from 'mysql2/promise'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import { jsonPathWalk, type StreamConn } from './jsonPathWalk.js'
import type { SqlRow } from './liveSchema.js'

const database = (): string => process.env.DB_NAME ?? 'quiver_sanitize'

async function open(): Promise<Connection> {
  const name = database()
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? '3306'),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? 'root',
    multipleStatements: true,
  })
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${name}\``)
  await conn.query(`USE \`${name}\``)
  return conn
}

async function reset(conn: Connection): Promise<void> {
  await conn.query('SET FOREIGN_KEY_CHECKS = 0')
  const [rows] = await conn.query('SHOW TABLES')
  for (const row of rows as Array<Record<string, string>>) {
    const name = Object.values(row)[0]
    if (name !== undefined) await conn.query(`DROP TABLE IF EXISTS \`${name}\``)
  }
  await conn.query('SET FOREIGN_KEY_CHECKS = 1')
}

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'operational_metadata', identifies: 'none', notes: 'fixture', ...partial }
}

const entries: MapEntry[] = [
  entry({ table: 'cdr_patient_measure', column: 'data', action: 'keep' }),
  entry({ table: 'cdr_patient_measure', path: 'data.ears[].transducer', action: 'keep' }),
  entry({ table: 'cdr_patient_measure', path: 'data.payload', action: 'secrets_null' }),
  entry({
    table: 'cdr_patient_measure',
    path: 'data.measurementConditions',
    action: 'keep',
    guard: 'open_map_scalars_or_short_codes',
  }),
]

function streaming(conn: Connection, sqlLog: string[]): StreamConn {
  const core = (
    conn as unknown as {
      connection: { query: (sql: string) => { stream: () => AsyncIterable<SqlRow> } }
    }
  ).connection
  return {
    streamQuery(sql: string) {
      sqlLog.push(sql)
      return core.query(sql).stream()
    },
  }
}

const clean = {
  ears: [{ transducer: 'air' }],
  payload: { secret: 'hide-me' },
  measurementConditions: { fresh: 1 },
}

describe('json path walk on MySQL', () => {
  let conn: Connection

  beforeAll(async () => {
    conn = await open()
  })

  beforeEach(async () => {
    await reset(conn)
    await conn.query(
      'CREATE TABLE `cdr_patient_measure` (`id` INT NOT NULL PRIMARY KEY, `data` JSON NULL)',
    )
  })

  afterAll(async () => {
    await conn.end()
  })

  it('streams 20000 rows on one cursor without DISTINCT', async () => {
    const doc = JSON.stringify(clean)
    for (let batch = 0; batch < 20; batch += 1) {
      const values: Array<[number, string]> = []
      for (let row = 0; row < 1000; row += 1) values.push([batch * 1000 + row + 1, doc])
      await conn.query('INSERT INTO `cdr_patient_measure` (`id`, `data`) VALUES ?', [values])
    }
    const sqlLog: string[] = []
    const before = process.memoryUsage().heapUsed
    const result = await jsonPathWalk(streaming(conn, sqlLog), entries)
    const growth = process.memoryUsage().heapUsed - before
    expect(sqlLog).toHaveLength(1)
    expect(sqlLog[0]).not.toContain('DISTINCT')
    expect(result.paths).toBe(5)
    expect(result.jsonWalkMs).toEqual(expect.any(Number))
    expect(growth).toBeLessThan(100 * 1024 * 1024)
  })

  it('fails a surprise key and ignores payload and measurementConditions', async () => {
    await conn.query('INSERT INTO `cdr_patient_measure` (`id`, `data`) VALUES (?, ?)', [
      1,
      JSON.stringify({
        ears: [{ transducer: 'air', surprise: 1 }],
        payload: { secret: 'x' },
        measurementConditions: { added: true },
      }),
    ])
    const sqlLog: string[] = []
    await expect(jsonPathWalk(streaming(conn, sqlLog), entries)).rejects.toThrow(
      /unmapped json path cdr_patient_measure.data.ears\[\].surprise/,
    )
  })
})
