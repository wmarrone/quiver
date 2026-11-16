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
import { plannerPrimitiveFields, type PrimitiveField } from './plannerPrimitiveFields.js'

const DATABASE = 'quiver_sanitize_primitives'

const MAP_YAML = `map_version: 1
entries:
  - table: rpt_org_planner_metric_snapshot
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: "Table class for the synthetic snapshot."
  - table: rpt_org_planner_metric_snapshot
    column: primitives
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: "Parent keep for a synthetic planner snapshot."
  - table: rpt_org_planner_metric_snapshot
    path: primitives
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: "Closed numeric object for the synthetic snapshot."
    shape: numeric_object
  - table: rpt_org_planner_metric_snapshot
    path: primitives.monthKeys[]
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: "Calendar month labels on the synthetic snapshot."
`

function snapshot(fields: readonly PrimitiveField[]): Record<string, unknown> {
  const doc: Record<string, unknown> = {}
  for (const field of fields) {
    if (field.kind === 'string[]') doc[field.name] = ['2026-1', '2026-2']
    else if (field.kind === 'number[]') doc[field.name] = [1, 0]
    else doc[field.name] = field.name.endsWith('ShareSum') ? 0.5 : 1
  }
  return doc
}

function textOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (value instanceof Uint8Array) return Buffer.from(value).toString('utf8')
  throw new Error('json cell was not text')
}

describe('numeric object on MySQL', () => {
  it('walks every current planner field and writes the snapshot back unchanged', async () => {
    const fields = plannerPrimitiveFields()
    const doc = snapshot(fields)
    expect(Object.keys(doc)).toHaveLength(fields.length)
    expect(fields).toHaveLength(80)
    const host = process.env.DB_HOST ?? '127.0.0.1'
    const port = Number(process.env.DB_PORT ?? '3306')
    const user = process.env.DB_USER ?? 'root'
    const password = process.env.DB_PASSWORD ?? 'root'
    const admin = await connectMysql({ host, port, user, password, database: 'mysql' })
    await admin.query(`CREATE DATABASE IF NOT EXISTS \`${DATABASE}\``)
    await admin.close()
    const conn = await connectMysql({ host, port, user, password, database: DATABASE })
    const dir = mkdtempSync(join(tmpdir(), 'sanitize-numeric-object-'))
    try {
      await conn.query('DROP TABLE IF EXISTS `rpt_org_planner_metric_snapshot`')
      await conn.query(
        'CREATE TABLE `rpt_org_planner_metric_snapshot` (`id` INT NOT NULL PRIMARY KEY, `primitives` JSON NOT NULL)',
      )
      await conn.query(
        'INSERT INTO `rpt_org_planner_metric_snapshot` (`id`, `primitives`) VALUES (?, CAST(? AS JSON))',
        [1, JSON.stringify(doc)],
      )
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
    determiner: Test
    role: privacy officer
    rationale: "Synthetic planner primitives round-trip as one numeric object."
`,
      )
      const walked = await jsonPathWalk(conn, loaded.map.entries)
      expect(walked.paths).toBeGreaterThan(0)
      await createWatermark(conn, '20261031-primitives', 'local', new Date('2026-10-31T00:00:00Z'))
      await applyJsonWrites(
        conn,
        loaded.map.entries,
        'numeric-object-pepper',
        new Date('2026-10-31T00:00:00Z'),
        '20261031-primitives',
      )
      const [stored] = await conn.query(
        'SELECT JSON_VALID(`primitives`) AS ok, CAST(`primitives` AS CHAR) AS text FROM `rpt_org_planner_metric_snapshot`',
      )
      const row = (stored as Array<{ ok: number; text: unknown }>)[0]
      expect(Number(row?.ok)).toBe(1)
      expect(JSON.parse(textOf(row?.text))).toEqual(doc)
      const bodies = new Map<string, Buffer>()
      await packDump({
        conn: smokeConn(conn),
        map: loaded.map,
        mapSha256: loaded.mapSha256,
        determinationPath,
        smoke: 'pass',
        runId: '20261031-primitives',
        cloneId: 'local-primitives',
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
      expect(dump).toContain('rpt_org_planner_metric_snapshot')
      expect(dump).toContain('atpShareSum')
      expect(dump).toContain('2026-1')
    } finally {
      await conn.close()
      const cleanup = await connectMysql({ host, port, user, password, database: 'mysql' })
      await cleanup.query(`DROP DATABASE IF EXISTS \`${DATABASE}\``)
      await cleanup.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
