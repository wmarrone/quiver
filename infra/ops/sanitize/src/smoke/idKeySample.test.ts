import { describe, expect, it } from 'vitest'
import type { MapEntry, MapFile } from '../map/mapSchema.js'
import type { LiveIndex, LiveSchema } from '../schema-coverage/liveSchema.js'
import type { SqlConn } from '../sqlConn.js'
import { captureSmokePreimage } from './smokeRules.js'

const NO_ID = [
  'user_org_membership',
  'auth_domain_org_membership',
  'cdr_org_ingest_lease',
  'platform_setting',
  'typeorm_metadata',
] as const

const note = 'fixture note for an id-key sample'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'operational_metadata', identifies: 'none', notes: note, ...partial }
}

function primary(table: string, columns: readonly string[]): LiveIndex[] {
  return columns.map((column, seq) => ({
    table,
    indexName: 'PRIMARY',
    column,
    nonUnique: false,
    seq: seq + 1,
  }))
}

function schema(): LiveSchema {
  return {
    columns: [],
    indexes: [
      ...NO_ID.flatMap((table) => primary(table, ['left_id', 'right_id'])),
      ...primary('org', ['id']),
    ],
    foreignKeys: [],
    triggers: [],
  }
}

function map(): MapFile {
  const kept = NO_ID.flatMap((table) => [
    entry({ table, column: 'kept', action: 'keep' }),
    entry({ table, path: 'doc.kept', action: 'keep' }),
  ])
  return {
    map_version: 5,
    entries: [
      ...kept,
      entry({ table: 'org', column: 'state', action: 'keep' }),
      entry({ table: 'org', path: 'profile.kept', action: 'keep' }),
    ],
  }
}

describe('smoke pre-image id key (SEC-PR69-03)', () => {
  it('skips the five tables without id and still samples an id table', async () => {
    const queried: string[] = []
    const conn: SqlConn = {
      host: '127.0.0.1',
      query: async (sql) => {
        for (const table of NO_ID) {
          if (sql.includes(`\`${table}\``)) throw new Error(`sampled ${table}`)
        }
        queried.push(sql)
        if (sql.includes('`org`')) return [{ id: 4, value: 'OH' }]
        return []
      },
    }
    const image = await captureSmokePreimage(conn, map(), schema(), null)
    expect(queried.some((sql) => sql.includes('FROM `org`') && sql.includes('`state`'))).toBe(true)
    expect(queried.some((sql) => sql.includes('JSON_EXTRACT') && sql.includes('`org`'))).toBe(true)
    expect(image.bytes['org\u0000state\u00004']).toBe('OH')
    expect(image.paths['org\u0000profile.kept\u00004']).toBe('OH')
    expect(queried.some((sql) => NO_ID.some((table) => sql.includes(table)))).toBe(false)
  })
})
