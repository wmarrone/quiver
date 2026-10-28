import { createWriteStream } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import type { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import type { S3Client } from '@aws-sdk/client-s3'
import mysql from 'mysql2/promise'
import { describe, expect, it } from 'vitest'
import { coverageGate } from './coverageGate.js'
import { loadLiveSchema, type SqlConn as CoverageConn } from './liveSchema.js'
import { loadMap } from '../map/loadMap.js'
import { packDump } from '../pack/packDump.js'
import { IDMAP_SQL } from '../remap/assignSurrogates.js'
import { SLUGMAP_SQL } from '../remap/slugRemap.js'
import type { SqlConn } from '../sqlConn.js'
import { WATERMARK_SQL } from '../sql/watermark.js'

const enabled = process.env.SANITIZE_REAL_SCHEMA === '1'
const mapPath = fileURLToPath(new URL('../../classification-map.yaml', import.meta.url))
const determinationPath = fileURLToPath(new URL('../../expert-determination.yaml', import.meta.url))

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`missing ${name}`)
  return value
}

async function openMysql(): Promise<{
  coverage: CoverageConn
  app: SqlConn
  close: () => Promise<void>
}> {
  const host = process.env.DB_HOST ?? '127.0.0.1'
  const conn = await mysql.createConnection({
    host,
    port: Number(process.env.DB_PORT ?? '3306'),
    user: required('DB_USER'),
    password: process.env.DB_PASSWORD ?? '',
    database: required('DB_NAME'),
  })
  const coverage: CoverageConn = {
    query: (sql, params) => conn.query(sql, params) as Promise<[unknown, unknown]>,
  }
  const app: SqlConn = {
    host,
    query: async (sql, params) => {
      const [rows] = await conn.query(sql, params as never)
      return Array.isArray(rows) ? (rows as unknown[]) : []
    },
  }
  return { coverage, app, close: () => conn.end() }
}

async function createHelpers(conn: CoverageConn): Promise<void> {
  await conn.query(WATERMARK_SQL)
  await conn.query(IDMAP_SQL)
  await conn.query(SLUGMAP_SQL)
}

async function writePack(app: SqlConn, outDir: string): Promise<void> {
  await mkdir(outDir, { recursive: true })
  const loaded = loadMap(mapPath)
  await packDump({
    conn: app,
    map: loaded.map,
    mapSha256: loaded.mapSha256,
    determinationPath,
    smoke: 'pass',
    runId: '20261028-abcd1234',
    cloneId: 'quiver-sanitize-20261028-abcd1234',
    cloneKind: 'clone',
    asOf: '2026-10-28T00:00:00.000Z',
    sanitizerCommit: 'a'.repeat(40),
    bucket: 'local',
    kmsKeyId: 'local',
    mysql: {
      host: app.host,
      user: required('DB_USER'),
      password: process.env.DB_PASSWORD ?? '',
      database: required('DB_NAME'),
    },
    s3: {} as S3Client,
    putBody: (key, body: Readable) => {
      const name = key.endsWith('.manifest.json') ? 'manifest.json' : 'pack.sql.gz'
      return pipeline(body, createWriteStream(`${outDir}/${name}`))
    },
  })
}

describe.skipIf(!enabled)('real schema round trip', () => {
  it('gates the migrated schema and writes the pack', async () => {
    const opened = await openMysql()
    try {
      await createHelpers(opened.coverage)
      const schema = await loadLiveSchema(opened.coverage)
      const loaded = loadMap(mapPath)
      expect(schema.columns.some((column) => column.table.startsWith('_sanitize_'))).toBe(true)
      coverageGate(schema, loaded.map.entries)
      await writePack(opened.app, required('SANITIZE_PACK_OUT'))
    } finally {
      await opened.close()
    }
  })
})
