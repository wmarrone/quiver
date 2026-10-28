import mysql from 'mysql2/promise'
import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import { createWatermark } from '../sql/watermark.js'
import type { LiveSchema, SqlConn } from '../schema-coverage/liveSchema.js'
import { assignSurrogates } from './assignSurrogates.js'

const schema: LiveSchema = {
  columns: [
    {
      table: 'org',
      column: 'id',
      dataType: 'int',
      columnType: 'int',
      characterMaximumLength: null,
      extra: 'auto_increment',
      nullable: false,
      columnKey: 'PRI',
    },
  ],
  indexes: [{ table: 'org', indexName: 'PRIMARY', column: 'id', nonUnique: false, seq: 1 }],
  foreignKeys: [],
  triggers: [],
}

function entry(): MapEntry {
  return {
    table: 'org',
    column: 'id',
    action: 'structural_remap',
    remap_format: 'surrogate_int',
    semantic_role: 'quiver_surrogate',
    identifies: 'organization',
    notes: 'Synthetic org ids for the surrogate rollback check.',
  }
}

describe('surrogate rollback', () => {
  it('rolls the id updates back when a later statement fails', async () => {
    // CREATE TABLE and ALTER TABLE run outside the transaction. The id
    // updates are the only work inside it, so ROLLBACK leaves every id
    // unchanged and the error still propagates for clone teardown.
    const database = process.env.DB_NAME ?? 'sanitize_surrogate_rollback'
    const admin = await mysql.createConnection({
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '3306'),
      user: process.env.DB_USER ?? 'root',
      password: process.env.DB_PASSWORD ?? 'root',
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
        if (sql.startsWith('UPDATE')) {
          updates += 1
          if (updates === 2) throw new Error('forced')
        }
        const [rows, fields] = await opened.query(sql, params)
        return [rows, fields]
      },
    }
    try {
      await opened.query('CREATE TABLE org (id INT NOT NULL PRIMARY KEY)')
      await opened.query('INSERT INTO org (id) VALUES (10), (20), (30)')
      await createWatermark(
        conn,
        '20261028-abcd1234',
        'quiver-prod-aurora',
        new Date('2026-10-28T00:00:00Z'),
      )
      await expect(
        assignSurrogates(conn, schema, [entry()], 'pepper-fixture-value', '20261028-abcd1234'),
      ).rejects.toThrow(/forced/)
      const [rows] = await opened.query('SELECT id FROM org ORDER BY id')
      expect((rows as Array<{ id: number }>).map((row) => row.id)).toEqual([10, 20, 30])
      const [checks] = await opened.query('SELECT @@FOREIGN_KEY_CHECKS AS checks')
      expect(Number((checks as Array<{ checks: number }>)[0]?.checks)).toBe(1)
    } finally {
      await opened.end()
      await admin.query(`DROP DATABASE IF EXISTS \`${database}\``)
      await admin.end()
    }
  })
})
