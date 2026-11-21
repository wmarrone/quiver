import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { connectMysql } from '../connectMysql.js'
import { loadMap } from '../map/loadMap.js'
import { packDump } from '../pack/packDump.js'
import { smokeConn } from '../sqlConn.js'
import { createWatermark } from '../sql/watermark.js'
import { applyJsonWrites } from '../transform/applyJsonWrites.js'
import { jsonPathWalk } from './jsonPathWalk.js'

const DATABASE = 'quiver_sanitize_jsoncell'

const MAP_YAML = `map_version: 1
entries:
  - table: json_cell
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: "Table class for the synthetic JSON column."
  - table: json_cell
    column: payload
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: "Parent keep for a synthetic JSON column."
  - table: json_cell
    path: payload.label
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: "Kept label on the object row."
  - table: json_cell
    path: payload.drop
    action: secrets_null
    semantic_role: secret
    identifies: none
    notes: "Cleared on the object row."
  - table: json_cell
    path: payload[]
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: "Kept array elements."
`

const rows: Array<{ id: number; value: unknown; after: unknown; kind: string }> = [
  { id: 1, value: 'https://example.test', after: 'https://example.test', kind: 'STRING' },
  { id: 2, value: 7, after: 7, kind: 'INTEGER' },
  { id: 3, value: true, after: true, kind: 'BOOLEAN' },
  { id: 4, value: null, after: null, kind: 'NULL' },
  {
    id: 5,
    value: { label: 'kept', drop: 'secret-token' },
    after: { label: 'kept', drop: null },
    kind: 'OBJECT',
  },
  { id: 6, value: [1, 'two', false, null], after: [1, 'two', false, null], kind: 'ARRAY' },
]

function textOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (value instanceof Uint8Array) return Buffer.from(value).toString('utf8')
  throw new Error('json cell was not text')
}

describe('json column round trip on MySQL', () => {
  it('keeps each JSON type through the path walk, the write, and the pack', async () => {
    const host = process.env.DB_HOST ?? '127.0.0.1'
    const port = Number(process.env.DB_PORT ?? '3306')
    const user = process.env.DB_USER ?? 'root'
    const password = process.env.DB_PASSWORD ?? 'root'
    const admin = await connectMysql({ host, port, user, password, database: 'mysql' })
    await admin.query(`CREATE DATABASE IF NOT EXISTS \`${DATABASE}\``)
    await admin.close()
    const conn = await connectMysql({ host, port, user, password, database: DATABASE })
    const dir = mkdtempSync(join(tmpdir(), 'sanitize-json-cell-'))
    try {
      await conn.query('DROP TABLE IF EXISTS `json_cell`')
      await conn.query(
        'CREATE TABLE `json_cell` (`id` INT NOT NULL PRIMARY KEY, `payload` JSON NOT NULL)',
      )
      for (const row of rows) {
        await conn.query('INSERT INTO `json_cell` (`id`, `payload`) VALUES (?, CAST(? AS JSON))', [
          row.id,
          JSON.stringify(row.value),
        ])
      }
      const mapPath = join(dir, 'map.yaml')
      const determinationPath = join(dir, 'determination.yaml')
      writeFileSync(mapPath, MAP_YAML)
      const loaded = loadMap(mapPath)
      writeFileSync(
        determinationPath,
        `determinations:
  - map_version: 1
    map_sha256: "${loaded.mapSha256}"
    date: 2026-10-31
    determiner: Mark
    role: privacy officer
    rationale: "Synthetic JSON types round-trip through one parse."
`,
      )
      const walked = await jsonPathWalk(conn, loaded.map.entries)
      expect(walked.paths).toBeGreaterThan(0)
      await createWatermark(conn, '20261031-jsoncell', 'local', new Date('2026-10-31T00:00:00Z'))
      await applyJsonWrites(
        conn,
        loaded.map.entries,
        'json-cell-round-trip-pepper',
        new Date('2026-10-31T00:00:00Z'),
        '20261031-jsoncell',
      )
      const [stored] = await conn.query(
        'SELECT `id` AS id, JSON_TYPE(`payload`) AS kind, JSON_VALID(`payload`) AS ok, CAST(`payload` AS CHAR) AS text FROM `json_cell` ORDER BY `id`',
      )
      const storedRows = stored as Array<{ id: number; kind: string; ok: number; text: unknown }>
      expect(storedRows).toHaveLength(rows.length)
      for (const row of rows) {
        const found = storedRows.find((item) => Number(item.id) === row.id)
        expect(found?.kind).toBe(row.kind)
        expect(Number(found?.ok)).toBe(1)
        expect(JSON.parse(textOf(found?.text))).toEqual(row.after)
      }
      const bodies = new Map<string, Buffer>()
      await packDump({
        conn: smokeConn(conn),
        map: loaded.map,
        mapSha256: loaded.mapSha256,
        determinationPath,
        smoke: 'pass',
        runId: '20261031-jsoncell',
        cloneId: 'local-jsoncell',
        cloneKind: 'none',
        source: 'local',
        asOf: '2026-10-31T00:00:00.000Z',
        sanitizerCommit: 'c'.repeat(40),
        mysql: { host, port, user, password, database: DATABASE },
        putBody: async (key, body) => {
          const chunks: Buffer[] = []
          for await (const chunk of body) chunks.push(Buffer.from(chunk))
          bodies.set(key, Buffer.concat(chunks))
        },
        keyFor: (suffix) => suffix,
      })
      const dump = gunzipSync(bodies.get('sql.gz') ?? Buffer.alloc(0)).toString('utf8')
      expect(dump).toContain('json_cell')
      expect(dump).toContain('https://example.test')
      expect(dump).not.toContain('secret-token')
      expect(dump).toContain('two')
    } finally {
      await conn.close()
      const cleanup = await connectMysql({ host, port, user, password, database: 'mysql' })
      await cleanup.query(`DROP DATABASE IF EXISTS \`${DATABASE}\``)
      await cleanup.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
