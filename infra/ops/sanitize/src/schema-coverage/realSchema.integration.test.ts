import { createWriteStream } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import type { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import type { S3Client } from '@aws-sdk/client-s3'
import mysql from 'mysql2/promise'
import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import { loadMap } from '../map/loadMap.js'
import { signedDetermination } from '../testSetup/signedDetermination.js'
import { packDump } from '../pack/packDump.js'
import { IDMAP_SQL } from '../remap/assignSurrogates.js'
import { SLUGMAP_SQL } from '../remap/slugRemap.js'
import { assertSmokeRules, captureSmokePreimage } from '../smoke/smokeRules.js'
import type { SqlConn } from '../sqlConn.js'
import { WATERMARK_SQL, createWatermark } from '../sql/watermark.js'
import { applyJsonWrites } from '../transform/applyJsonWrites.js'
import { loadZip3Population } from '../transform/zip3Table.js'
import { coverageGate } from './coverageGate.js'
import { loadLocalDocuments, sanitizePackageRoot } from '../pin/imageSchema.js'
import { loadLiveSchema, type SqlConn as CoverageConn } from './liveSchema.js'

const NO_ID_TABLES = [
  'user_org_membership',
  'auth_domain_org_membership',
  'cdr_org_ingest_lease',
  'platform_setting',
  'typeorm_metadata',
]

const SUBSCALE_SLUG = 'subscale-sec05'
const SUBSCALE_RUN = '20261029-subscale05'
const enabled = process.env.SANITIZE_REAL_SCHEMA === '1'
const mapPath = fileURLToPath(new URL('../../classification-map.yaml', import.meta.url))
const signedMap = loadMap(mapPath)
const determinationPath = signedDetermination(signedMap.mapSha256, signedMap.map.map_version)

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
    source: 'prod-clone',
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

async function gateAndPack(): Promise<void> {
  const opened = await openMysql()
  try {
    await createHelpers(opened.coverage)
    const schema = await loadLiveSchema(opened.coverage)
    const loaded = loadMap(mapPath)
    expect(schema.columns.some((column) => column.table.startsWith('_sanitize_'))).toBe(true)
    const columns = loadLocalDocuments(sanitizePackageRoot()).columns
    coverageGate(schema, loaded.map.entries, loaded.map.safe_table_waivers ?? [], columns)
    await writePack(opened.app, required('SANITIZE_PACK_OUT'))
  } finally {
    await opened.close()
  }
}

function preimageEntries(entries: readonly MapEntry[]): MapEntry[] {
  // A migrated database is not a sanitized copy. The assert still reads every
  // sampled path; shape checks run after a write pass, which this step does not do.
  return entries.filter(
    (entry) =>
      entry.action === 'keep' &&
      entry.path === undefined &&
      entry.generalize === undefined &&
      entry.guard === undefined &&
      entry.rewrite === undefined,
  )
}

async function smokeMigrated(): Promise<void> {
  const opened = await openMysql()
  await createHelpers(opened.coverage)
  const captured: string[] = []
  const recording: SqlConn = {
    host: opened.app.host,
    query: async (sql, params) => {
      captured.push(sql)
      return opened.app.query(sql, params)
    },
  }
  try {
    const schema = await loadLiveSchema(opened.coverage)
    const loaded = loadMap(mapPath)
    const preimage = await captureSmokePreimage(recording, loaded.map, schema, 50)
    const assertMap = { ...loaded.map, entries: preimageEntries(loaded.map.entries) }
    await assertSmokeRules({
      conn: opened.app,
      map: assertMap,
      asOf: '2026-10-28T00:00:00.000Z',
      populations: loadZip3Population().table,
      preimage,
      sampleLimit: 50,
    })
    // Whole-column sampling is gone (QVR-121 B7). Kept JSON inner paths are still read by id.
    expect(captured.some((sql) => sql.includes('JSON_EXTRACT'))).toBe(true)
    for (const table of NO_ID_TABLES) {
      expect(
        captured.some((sql) => sql.includes(`\`${table}\``)),
        table,
      ).toBe(false)
    }
  } finally {
    await opened.close()
  }
}

function withoutDefinition(entries: readonly MapEntry[]): MapEntry[] {
  return entries.filter(
    (entry) =>
      !(entry.table === 'rpt_org_planner_metric_snapshot' && entry.column === 'definition_version'),
  )
}

function withoutOrgDomain(entries: readonly MapEntry[]): MapEntry[] {
  return entries.map((entry) => {
    if (entry.table !== 'scheduled_work_item' || entry.column !== 'org_id') return entry
    const copy: MapEntry = { ...entry }
    delete copy.remap_domain
    return copy
  })
}

async function negativeGate(): Promise<void> {
  const opened = await openMysql()
  try {
    const schema = await loadLiveSchema(opened.coverage)
    const loaded = loadMap(mapPath)
    const entries = loaded.map.entries
    const waivers = loaded.map.safe_table_waivers ?? []
    const columns = loadLocalDocuments(sanitizePackageRoot()).columns
    expect(() => coverageGate(schema, withoutDefinition(entries), waivers, columns)).not.toThrow()
    const withoutGiven = entries.filter(
      (entry) => !(entry.table === 'cdr_patient' && entry.column === 'given_name'),
    )
    expect(() => coverageGate(schema, withoutGiven, waivers, columns)).toThrow(
      'unmapped column cdr_patient.given_name',
    )
    expect(() => coverageGate(schema, withoutOrgDomain(entries), waivers, columns)).toThrow(
      'surrogate_int missing remap_domain scheduled_work_item.org_id',
    )
  } finally {
    await opened.close()
  }
}

async function insertedId(conn: CoverageConn): Promise<number> {
  const [rows] = await conn.query('SELECT LAST_INSERT_ID() AS id')
  const id = (rows as { id: number }[])[0]?.id
  if (!id) throw new Error('insert did not return an id')
  return Number(id)
}

async function clearSubscaleFixture(conn: CoverageConn): Promise<void> {
  await conn.query('SET FOREIGN_KEY_CHECKS = 0')
  await conn.query(
    `DELETE r FROM \`workflow_response\` r
      INNER JOIN \`workflow_assignment_item\` i ON i.\`id\` = r.\`workflow_assignment_item_id\`
      INNER JOIN \`workflow_definition\` d ON d.\`id\` = i.\`workflow_definition_id\`
      WHERE d.\`slug\` = ?`,
    [SUBSCALE_SLUG],
  )
  await conn.query(
    `DELETE i FROM \`workflow_assignment_item\` i
      INNER JOIN \`workflow_definition\` d ON d.\`id\` = i.\`workflow_definition_id\`
      WHERE d.\`slug\` = ?`,
    [SUBSCALE_SLUG],
  )
  await conn.query('DELETE FROM `workflow_definition` WHERE `slug` = ?', [SUBSCALE_SLUG])
  await conn.query('DELETE FROM `_sanitize_clone_watermark` WHERE `run_id` = ?', [SUBSCALE_RUN])
  await conn.query('SET FOREIGN_KEY_CHECKS = 1')
}

async function seedSubscaleRow(conn: CoverageConn): Promise<void> {
  const definition = JSON.stringify({ scoring: [{ subscales: [{ name: 'physical' }] }] })
  const scores = JSON.stringify([{ subscales: { physical: 1, phone: 2 } }])
  await conn.query('SET FOREIGN_KEY_CHECKS = 0')
  await conn.query(
    'INSERT INTO `workflow_definition` (`slug`, `version`, `title`, `schema`) VALUES (?, 1, ?, ?)',
    [SUBSCALE_SLUG, 'Fixture definition', definition],
  )
  const definitionId = await insertedId(conn)
  await conn.query(
    'INSERT INTO `workflow_assignment_item` (`workflow_assignment_id`, `workflow_definition_id`, `definition_version`) VALUES (1, ?, 1)',
    [definitionId],
  )
  const itemId = await insertedId(conn)
  await conn.query(
    'INSERT INTO `workflow_response` (`workflow_assignment_item_id`, `answers`, `scores`) VALUES (?, ?, ?)',
    [itemId, '{}', scores],
  )
  await conn.query('SET FOREIGN_KEY_CHECKS = 1')
}

function subscaleGuard(entries: readonly MapEntry[]): MapEntry {
  const found = entries.find(
    (entry) => entry.table === 'workflow_response' && entry.path === 'scores[].subscales',
  )
  if (found?.guard !== 'subscales_number_map') throw new Error('missing subscales guard')
  return found
}

async function storedScores(conn: CoverageConn): Promise<unknown> {
  const [rows] = await conn.query(
    `SELECT r.\`scores\` AS scores
      FROM \`workflow_response\` r
      INNER JOIN \`workflow_assignment_item\` i ON i.\`id\` = r.\`workflow_assignment_item_id\`
      INNER JOIN \`workflow_definition\` d ON d.\`id\` = i.\`workflow_definition_id\`
      WHERE d.\`slug\` = ?`,
    [SUBSCALE_SLUG],
  )
  const stored = (rows as { scores: unknown }[])[0]?.scores
  return typeof stored === 'string' ? (JSON.parse(stored) as unknown) : stored
}

async function rewriteSubscales(): Promise<void> {
  const opened = await openMysql()
  try {
    await createHelpers(opened.coverage)
    await clearSubscaleFixture(opened.coverage)
    await seedSubscaleRow(opened.coverage)
    await createWatermark(
      opened.coverage,
      SUBSCALE_RUN,
      'quiver-sanitize-fixture',
      new Date('2026-10-28T00:00:00Z'),
    )
    const loaded = loadMap(mapPath)
    await applyJsonWrites(
      opened.coverage,
      [subscaleGuard(loaded.map.entries)],
      'appendix-test-pepper',
      new Date('2026-10-28T00:00:00Z'),
      SUBSCALE_RUN,
    )
    expect(await storedScores(opened.coverage)).toEqual([{ subscales: { physical: 1 } }])
  } finally {
    try {
      await clearSubscaleFixture(opened.coverage)
    } finally {
      await opened.close()
    }
  }
}

async function generatedMetadata(): Promise<void> {
  const opened = await openMysql()
  try {
    const rows = await opened.app.query('SELECT `type` AS type FROM `typeorm_metadata`')
    for (const row of rows) expect((row as { type: unknown }).type).toBe('GENERATED_COLUMN')
  } finally {
    await opened.close()
  }
}

describe.skipIf(!enabled)('real schema round trip', () => {
  it('gates the migrated schema and writes the pack', gateAndPack)
  it('runs the smoke pre-image and the smoke assert on the migrated schema', smokeMigrated)
  it('fails the gate when a live column or a surrogate domain is removed', negativeGate)
  it('rejects a typeorm_metadata row that is not a generated column', generatedMetadata)
  it('rewrites a subscales map on the migrated schema', rewriteSubscales)
})
