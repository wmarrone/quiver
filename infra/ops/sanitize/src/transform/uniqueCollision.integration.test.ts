import { createHmac } from 'node:crypto'
import mysql from 'mysql2/promise'
import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { LiveSchema, SqlConn } from '../schema-coverage/liveSchema.js'
import { createWatermark } from '../sql/watermark.js'
import type { Digest } from './fakeFormats.js'
import { applyColumnWrites } from './applyColumnWrites.js'

const pepper = 'appendix-test-pepper'
const runId = '20261028-abcd1234'
const notes = 'Synthetic collision rows for the unique-index writer.'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'operational_metadata', identifies: 'none', notes, ...partial }
}

function digest(): Digest {
  const collided = new Set(['A', 'B', 'C', 'a@clinic.test', 'b@clinic.test', 'c@clinic.test'])
  return (key, parts) => {
    if (parts.length === 3 && collided.has(parts[2] ?? '')) return 'ab'.repeat(32)
    return createHmac('sha256', key).update(parts.join('\u0000'), 'utf8').digest('hex')
  }
}

const schema: LiveSchema = {
  columns: [
    {
      table: 'person',
      column: 'ehr_id',
      dataType: 'varchar',
      columnType: 'varchar(64)',
      characterMaximumLength: 64,
      extra: '',
      nullable: false,
      columnKey: 'MUL',
    },
    {
      table: 'user',
      column: 'email',
      dataType: 'varchar',
      columnType: 'varchar(255)',
      characterMaximumLength: 255,
      extra: '',
      nullable: true,
      columnKey: 'UNI',
    },
  ],
  indexes: [
    { table: 'person', indexName: 'PRIMARY', column: 'id', nonUnique: false, seq: 1 },
    { table: 'person', indexName: 'uq_org_ehr', column: 'org_id', nonUnique: false, seq: 1 },
    { table: 'person', indexName: 'uq_org_ehr', column: 'ehr_id', nonUnique: false, seq: 2 },
    { table: 'user', indexName: 'PRIMARY', column: 'id', nonUnique: false, seq: 1 },
    { table: 'user', indexName: 'uq_user_email', column: 'email', nonUnique: false, seq: 1 },
  ],
  foreignKeys: [],
  triggers: [],
}

async function createFixture(conn: mysql.Connection): Promise<void> {
  await conn.query('CREATE TABLE org (id INT NOT NULL PRIMARY KEY, type INT NOT NULL)')
  await conn.query(
    'CREATE TABLE auth_domain (id INT NOT NULL PRIMARY KEY, org_id INT NOT NULL, domain VARCHAR(255) NOT NULL, deactivated_at DATETIME NULL)',
  )
  await conn.query(
    'CREATE TABLE `user` (id INT NOT NULL PRIMARY KEY, email VARCHAR(255) NULL, org_id INT NOT NULL, UNIQUE KEY uq_user_email (email))',
  )
  await conn.query(
    'CREATE TABLE person (id INT NOT NULL PRIMARY KEY, org_id INT NOT NULL, ehr_id VARCHAR(64) NOT NULL, UNIQUE KEY uq_org_ehr (org_id, ehr_id))',
  )
  await conn.query('INSERT INTO org (id, type) VALUES (1, 1), (2, 1)')
  await conn.query(
    'INSERT INTO auth_domain (id, org_id, domain, deactivated_at) VALUES (1, 1, ?, NULL), (2, 2, ?, NULL)',
    ['rewritten.example.com', 'other.example.com'],
  )
  await conn.query(
    'INSERT INTO `user` (id, email, org_id) VALUES (1, ?, 1), (2, ?, 1), (3, ?, 1)',
    ['a@clinic.test', 'b@clinic.test', 'c@clinic.test'],
  )
  await conn.query(
    'INSERT INTO person (id, org_id, ehr_id) VALUES (1, 1, ?), (2, 1, ?), (3, 1, ?), (4, 2, ?)',
    ['A', 'B', 'C', 'A'],
  )
}

describe('unique-index collisions (SEC-PR69-04)', () => {
  it('finishes when fakes collide within one page and across pages', async () => {
    const database = 'sanitize_unique_collision'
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
    let personPages = 0
    let userPages = 0
    const conn: SqlConn = {
      query: async (sql, params) => {
        if (sql.includes('FROM `person`') && sql.includes('`id` >')) personPages += 1
        if (sql.includes('FROM `user`') && sql.includes('u.id >')) userPages += 1
        const [rows, fields] = await opened.query(sql, params)
        return [rows, fields]
      },
    }
    try {
      await createFixture(opened)
      await createWatermark(
        conn,
        runId,
        'quiver-sanitize-fixture',
        new Date('2026-10-28T00:00:00Z'),
      )
      await applyColumnWrites(
        conn,
        schema,
        [
          entry({ table: 'person', column: 'ehr_id', action: 'scrub_fake', fake_format: 'opaque' }),
          entry({
            table: 'user',
            column: 'email',
            action: 'scrub_fake',
            fake_format: 'email_org_domain',
          }),
        ],
        pepper,
        new Date('2026-10-28T00:00:00Z'),
        runId,
        { digest: digest(), pageSize: 2 },
      )
      const [people] = await opened.query('SELECT id, org_id, ehr_id FROM person ORDER BY id')
      const rows = people as Array<{ id: number; org_id: number; ehr_id: string }>
      const [first, second, third, fourth] = rows
      expect(personPages).toBe(3)
      expect(userPages).toBe(2)
      expect(first?.ehr_id).not.toBe('A')
      expect(fourth?.ehr_id).toBe(first?.ehr_id)
      expect(second?.ehr_id).not.toBe(first?.ehr_id)
      expect(third?.ehr_id).not.toBe(first?.ehr_id)
      expect(second?.ehr_id).not.toBe(third?.ehr_id)
      expect(new Set(rows.filter((row) => row.org_id === 1).map((row) => row.ehr_id)).size).toBe(3)
      const [users] = await opened.query('SELECT id, email FROM `user` ORDER BY id')
      const emails = (users as Array<{ email: string }>).map((row) => row.email)
      expect(new Set(emails).size).toBe(3)
      expect(emails.some((email) => email.endsWith('@clinic.test'))).toBe(false)
    } finally {
      await opened.end()
      await admin.query(`DROP DATABASE IF EXISTS \`${database}\``)
      await admin.end()
    }
  })
})
