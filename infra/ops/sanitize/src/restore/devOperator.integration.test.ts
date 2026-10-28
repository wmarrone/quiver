import { createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import mysql from 'mysql2/promise'
import { describe, expect, it } from 'vitest'
import type { SqlConn } from '../sqlConn.js'
import { restorePack } from './restorePack.js'

const PACK = `CREATE TABLE org (id INT PRIMARY KEY, type INT);
CREATE TABLE user (
  id INT PRIMARY KEY,
  org_id INT,
  email VARCHAR(255),
  cognito_sub VARCHAR(255),
  deactivated_at DATETIME NULL
);
INSERT INTO org (id, type) VALUES (1, 0);
INSERT INTO user (id, org_id, email, cognito_sub, deactivated_at) VALUES
  (2, 1, 'second@example.invalid', 'sub-2', NULL),
  (1, 1, 'first@example.invalid', 'sub-1', NULL);
`

function databaseName(): string {
  return process.env.DB_NAME ?? 'sanitize_dev_operator'
}

function writePack(): { packPath: string; manifestPath: string } {
  const dir = mkdtempSync(join(tmpdir(), 'sanitize-dev-operator-'))
  const gzip = gzipSync(PACK)
  const packPath = join(dir, 'pack.sql.gz')
  writeFileSync(packPath, gzip)
  const manifestPath = join(dir, 'manifest.json')
  writeFileSync(
    manifestPath,
    JSON.stringify({ sha256: createHash('sha256').update(gzip).digest('hex') }),
  )
  return { packPath, manifestPath }
}

describe('dev operator restore (QVR-20)', () => {
  it('updates the lowest active Platform user after importing a real pack', async () => {
    const password = process.env.DB_PASSWORD ?? 'root'
    const database = databaseName()
    const admin = await mysql.createConnection({
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '3306'),
      user: process.env.DB_USER ?? 'root',
      password,
      multipleStatements: true,
      connectTimeout: 5000,
    })
    await admin.query(`DROP DATABASE IF EXISTS \`${database}\``)
    await admin.query(`CREATE DATABASE \`${database}\``)
    const opened = await mysql.createConnection({
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '3306'),
      user: process.env.DB_USER ?? 'root',
      password,
      database,
      connectTimeout: 5000,
    })
    const conn: SqlConn = {
      host: process.env.DB_HOST ?? '127.0.0.1',
      query: async (sql, params) => {
        const [rows] = await opened.query(sql, params as never[])
        return Array.isArray(rows) ? rows : []
      },
    }
    const files = writePack()
    try {
      await restorePack({
        ...files,
        host: '127.0.0.1',
        devOperatorEmail: 'linked@example.invalid',
        conn,
        mysql: {
          host: process.env.DB_HOST ?? '127.0.0.1',
          port: Number(process.env.DB_PORT ?? '3306'),
          user: process.env.DB_USER ?? 'root',
          password,
          database,
        },
      })
      const [rows] = await opened.query('SELECT id, email, cognito_sub FROM user ORDER BY id')
      const listed = rows as Array<{ id: number; email: string; cognito_sub: string | null }>
      expect(listed).toEqual([
        { id: 1, email: 'linked@example.invalid', cognito_sub: null },
        { id: 2, email: 'second@example.invalid', cognito_sub: 'sub-2' },
      ])
    } finally {
      await opened.end()
      await admin.query(`DROP DATABASE IF EXISTS \`${database}\``)
      await admin.end()
    }
  })
})
