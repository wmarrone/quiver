import mysql from 'mysql2/promise'
import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import { WRITE_PAGE } from '../sql/batchUpdate.js'
import { createWatermark } from '../sql/watermark.js'
import type { LiveSchema, SqlConn } from '../schema-coverage/liveSchema.js'
import { generalizeDob } from './generalizeDob.js'
import { applyColumnWrites } from './applyColumnWrites.js'

const ROWS = 50_000
const CHANGED = 40_000
const AS_OF = '2026-10-28'
const RUN_ID = '20261028-abcd1234'

function entry(): MapEntry {
  return {
    table: 'patient',
    column: 'date_of_birth',
    action: 'keep',
    generalize: 'dob_month_cap90',
    semantic_role: 'operational_metadata',
    identifies: 'none',
    notes: 'Synthetic dates for the batched generalize check.',
  }
}

const schema: LiveSchema = {
  columns: [
    {
      table: 'patient',
      column: 'date_of_birth',
      dataType: 'date',
      columnType: 'date',
      characterMaximumLength: null,
      extra: '',
      nullable: true,
      columnKey: '',
    },
  ],
  indexes: [],
  foreignKeys: [],
  triggers: [],
}

async function insertRows(conn: mysql.Connection): Promise<void> {
  const batch = 1000
  for (let offset = 0; offset < ROWS; offset += batch) {
    const values: string[] = []
    const params: Array<number | string | null> = []
    for (let index = 0; index < batch; index += 1) {
      const id = offset + index + 1
      const dob = id <= CHANGED ? '1990-06-15' : id <= ROWS - 10 ? '1990-06-01' : null
      values.push('(?, ?)')
      params.push(id, dob)
    }
    await conn.query(`INSERT INTO patient (id, date_of_birth) VALUES ${values.join(', ')}`, params)
  }
}

describe('batched column writes', () => {
  it('generalizes 50000 dates with one statement per page', async () => {
    const database = process.env.DB_NAME ?? 'sanitize_batch_writes'
    const admin = await mysql.createConnection({
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '3306'),
      user: process.env.DB_USER ?? 'root',
      password: process.env.DB_PASSWORD ?? 'root',
      multipleStatements: true,
      connectTimeout: 5000,
    })
    await admin.query(`DROP DATABASE IF EXISTS \`${database}\``)
    await admin.query(`CREATE DATABASE \`${database}\``)
    const opened = await mysql.createConnection({
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '3306'),
      user: process.env.DB_USER ?? 'root',
      password: process.env.DB_PASSWORD ?? 'root',
      database,
      connectTimeout: 5000,
    })
    let updates = 0
    const conn: SqlConn = {
      query: async (sql, params) => {
        if (sql.startsWith('UPDATE')) updates += 1
        const [rows, fields] = await opened.query(sql, params)
        return [rows, fields]
      },
    }
    try {
      await opened.query('CREATE TABLE patient (id INT PRIMARY KEY, date_of_birth DATE NULL)')
      await insertRows(opened)
      await createWatermark(conn, RUN_ID, 'quiver-prod-aurora', new Date('2026-10-28T00:00:00Z'))
      await applyColumnWrites(
        conn,
        schema,
        [entry()],
        'pepper-fixture-value',
        new Date(`${AS_OF}T00:00:00Z`),
        RUN_ID,
      )
      expect(updates).toBe(Math.ceil(CHANGED / WRITE_PAGE))
      const [counted] = await opened.query(
        `SELECT DATE_FORMAT(date_of_birth, '%Y-%m-%d') AS dob, COUNT(*) AS n
          FROM patient GROUP BY dob ORDER BY dob IS NULL, dob`,
      )
      const groups = counted as Array<{ dob: string | null; n: number }>
      expect(
        groups.map((row) => ({
          dob: row.dob,
          n: Number(row.n),
        })),
      ).toEqual([
        { dob: generalizeDob('1990-06-15', AS_OF), n: ROWS - 10 },
        { dob: null, n: 10 },
      ])
    } finally {
      await opened.end()
      await admin.query(`DROP DATABASE IF EXISTS \`${database}\``)
      await admin.end()
    }
  })
})
