import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import mysql from 'mysql2/promise'
import { describe, expect, it } from 'vitest'
import type { SqlConn } from '../sqlConn.js'
import { applyDevOperator } from './devOperator.js'
import { restorePack } from './restorePack.js'

const PACK = `CREATE TABLE org (id INT PRIMARY KEY, type INT);
CREATE TABLE user (
  id INT PRIMARY KEY,
  org_id INT,
  email VARCHAR(255),
  cognito_sub VARCHAR(255),
  is_admin TINYINT NOT NULL DEFAULT 0,
  deactivated_at DATETIME NULL
);
CREATE TABLE auth_domain (
  id INT PRIMARY KEY,
  org_id INT,
  domain VARCHAR(255),
  provider_type VARCHAR(30),
  cognito_idp_name VARCHAR(255) NULL,
  email_otp_login_enabled TINYINT,
  sync_status VARCHAR(32),
  deactivated_at DATETIME NULL
);
CREATE TABLE user_org_membership (
  user_id INT,
  org_id INT,
  is_admin TINYINT,
  is_provider TINYINT,
  deactivated_at DATETIME NULL,
  PRIMARY KEY (user_id, org_id)
);
INSERT INTO org (id, type) VALUES (1, 0), (2, 1);
INSERT INTO user (id, org_id, email, cognito_sub, deactivated_at) VALUES
  (2, 1, 'second@example.invalid', 'sub-2', NULL),
  (1, 1, 'first@example.invalid', 'sub-1', NULL);
INSERT INTO auth_domain (id, org_id, domain, provider_type, cognito_idp_name, email_otp_login_enabled, sync_status, deactivated_at)
  VALUES (3, 1, 'old.example.net', 'oidc', 'Okta', 1, 'active', NULL);
`

function databaseName(): string {
  return 'sanitize_dev_operator'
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
        importPack: async (packPath) => {
          const sql = gunzipSync(readFileSync(packPath)).toString('utf8')
          await admin.query(`USE \`${database}\`; ${sql}`)
        },
      })
      const [rows] = await opened.query('SELECT id, email, cognito_sub FROM user ORDER BY id')
      const listed = rows as Array<{ id: number; email: string; cognito_sub: string | null }>
      expect(listed).toEqual([
        { id: 1, email: 'linked@example.invalid', cognito_sub: null },
        { id: 2, email: 'second@example.invalid', cognito_sub: 'sub-2' },
      ])
      const [domains] = await opened.query(
        'SELECT domain, provider_type, cognito_idp_name, email_otp_login_enabled FROM auth_domain WHERE id = 3',
      )
      expect(domains).toEqual([
        {
          domain: 'example.invalid',
          provider_type: 'cognito_native',
          cognito_idp_name: null,
          email_otp_login_enabled: 0,
        },
      ])
      const [members] = await opened.query(
        'SELECT user_id, org_id, is_admin, deactivated_at FROM user_org_membership',
      )
      expect(members).toEqual([{ user_id: 1, org_id: 1, is_admin: 1, deactivated_at: null }])
      await expect(applyDevOperator(conn, 'person@clinic.example.com')).rejects.toThrow(
        /example.com/,
      )
      await opened.query(
        `INSERT INTO auth_domain (id, org_id, domain, provider_type, cognito_idp_name, email_otp_login_enabled, sync_status)
         VALUES (4, 2, 'taken.example.net', 'oidc', 'Okta', 0, 'active')`,
      )
      await expect(applyDevOperator(conn, 'person@taken.example.net')).rejects.toThrow(
        /another org/,
      )
      await opened.query(
        `INSERT INTO auth_domain (id, org_id, domain, provider_type, cognito_idp_name, email_otp_login_enabled, sync_status)
         VALUES (5, 1, 'mine.example.net', 'oidc', 'Okta', 1, 'active')`,
      )
      await applyDevOperator(conn, 'person@mine.example.net')
      const [reused] = await opened.query(
        'SELECT id, provider_type, cognito_idp_name FROM auth_domain WHERE domain = ?',
        ['mine.example.net'],
      )
      expect(reused).toEqual([{ id: 5, provider_type: 'cognito_native', cognito_idp_name: null }])
    } finally {
      await opened.end()
      await admin.query(`DROP DATABASE IF EXISTS \`${database}\``)
      await admin.end()
    }
  })
})
