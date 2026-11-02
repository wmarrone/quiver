import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import type { Readable } from 'node:stream'
import mysql from 'mysql2/promise'
import { describe, expect, it } from 'vitest'
import { loadMapBytes } from '../map/loadMap.js'
import { packDump } from '../pack/packDump.js'
import type { SqlConn as PackConn } from '../sqlConn.js'
import { createWatermark } from '../sql/watermark.js'
import { loadLiveSchema, type SqlConn } from './liveSchema.js'
import { applyColumnWrites } from '../transform/applyColumnWrites.js'

const DATABASE = 'quiver_sanitize_classes'
const RUN_ID = '20261031-classes'
const MAP = `map_version: 5
entries:
  - table: clinic
    class: safe
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Safe fixture table.
  - table: person
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Phi fixture table.
  - table: person
    column: given_name
    action: scrub_fake
    fake_format: opaque
    semantic_role: direct_identifier
    identifies: patient
    notes: Fake the person name.
`

function mysqlOptions(database?: string) {
  return {
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? '3306'),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? 'root',
    database,
    multipleStatements: true,
  }
}

describe('table class fixture pack', () => {
  it('keeps a safe row as stored and transforms the phi column in the pack', async () => {
    const admin = await mysql.createConnection(mysqlOptions())
    await admin.query(`DROP DATABASE IF EXISTS \`${DATABASE}\``)
    await admin.query(`CREATE DATABASE \`${DATABASE}\``)
    const opened = await mysql.createConnection(mysqlOptions(DATABASE))
    const coverage: SqlConn = {
      query: async (sql, params) => {
        const [rows, fields] = await opened.query(sql, params)
        return [rows, fields]
      },
    }
    const packConn: PackConn = {
      host: '127.0.0.1',
      query: async (sql, params) => {
        const [rows] = await opened.query(sql, params as never)
        return Array.isArray(rows) ? (rows as unknown[]) : []
      },
    }
    const files = new Map<string, Buffer>()
    const scratch = mkdtempSync(join(tmpdir(), 'sanitize-class-'))
    try {
      await opened.query(
        'CREATE TABLE clinic (id INT PRIMARY KEY, name VARCHAR(32) NOT NULL, extra_label VARCHAR(32) NOT NULL)',
      )
      await opened.query(
        'CREATE TABLE person (id INT PRIMARY KEY, given_name VARCHAR(64) NOT NULL)',
      )
      await opened.query(
        "INSERT INTO clinic (id, name, extra_label) VALUES (1, 'North', 'kept-label')",
      )
      await opened.query("INSERT INTO person (id, given_name) VALUES (1, 'Jordan')")
      const loaded = loadMapBytes(Buffer.from(MAP))
      const determinationPath = join(scratch, 'determination.yaml')
      writeFileSync(
        determinationPath,
        `determinations:\n  - map_version: 5\n    map_sha256: "${loaded.mapSha256}"\n    date: 2026-10-31\n    determiner: Mark\n    role: privacy officer\n    rationale: "Fixture determination for the two-table class pack."\n`,
      )
      await createWatermark(coverage, RUN_ID, 'local', new Date('2026-10-31T00:00:00Z'))
      await applyColumnWrites(
        coverage,
        await loadLiveSchema(coverage),
        loaded.map.entries,
        'pepper-fixture-value',
        new Date('2026-10-31T00:00:00Z'),
        RUN_ID,
      )
      const [clinic] = await opened.query('SELECT name, extra_label FROM clinic')
      expect(clinic).toEqual([{ name: 'North', extra_label: 'kept-label' }])
      const [person] = await opened.query('SELECT given_name FROM person')
      expect((person as Array<{ given_name: string }>)[0]?.given_name).not.toBe('Jordan')
      await packDump({
        conn: packConn,
        map: loaded.map,
        mapSha256: loaded.mapSha256,
        determinationPath,
        smoke: 'pass',
        runId: RUN_ID,
        cloneId: 'local',
        cloneKind: 'none',
        source: 'local',
        asOf: '2026-10-31T00:00:00Z',
        sanitizerCommit: 'a'.repeat(40),
        mysql: {
          ...mysqlOptions(DATABASE),
          database: DATABASE,
          user: process.env.DB_USER ?? 'root',
        },
        putBody: async (_key, body: Readable) => {
          const chunks: Buffer[] = []
          for await (const chunk of body) chunks.push(Buffer.from(chunk))
          files.set(_key, Buffer.concat(chunks))
        },
      })
      const gzip = files.get('packs/20261031-classes.sql.gz')
      if (gzip === undefined) throw new Error('missing pack')
      const packed = gunzipSync(gzip).toString('utf8')
      expect(packed).toContain('kept-label')
      expect(packed).not.toContain('Jordan')
    } finally {
      await opened.end()
      await admin.query(`DROP DATABASE IF EXISTS \`${DATABASE}\``)
      await admin.end()
      rmSync(scratch, { recursive: true, force: true })
    }
  })
})
