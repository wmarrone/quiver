import type { MapFile } from '../map/mapSchema.js'
import { describe, expect, it } from 'vitest'
import { innerKeepPaths, jsonExtractPath, parentColumn } from './jsonPath.js'
import { assertGuards } from './guardSmoke.js'
import { matchesFakeFormat } from './fakeFormatRegex.js'
import { schemaCheck } from './schemaCheck.js'
import type { SqlConn } from '../sqlConn.js'

const map: MapFile = {
  map_version: 5,
  entries: [
    {
      table: 'doc',
      column: 'data',
      action: 'keep',
      semantic_role: 'clinical_measurement',
      identifies: 'patient',
      notes: 'Parent document.',
    },
    {
      table: 'doc',
      path: 'data.kept',
      action: 'keep',
      semantic_role: 'clinical_measurement',
      identifies: 'patient',
      notes: 'Unchanged inner path.',
    },
    {
      table: 'doc',
      path: 'data.changed',
      action: 'scrub_fake',
      fake_format: 'opaque',
      semantic_role: 'free_text',
      identifies: 'patient',
      notes: 'Changed inner path.',
    },
    {
      table: 'note',
      column: 'body',
      action: 'keep',
      guard: 'redact_error_line_200',
      semantic_role: 'free_text',
      identifies: 'none',
      notes: 'Redacted line.',
    },
    {
      table: 'label',
      column: 'name',
      action: 'keep',
      guard: 'min_count_5_or_fake',
      semantic_role: 'free_text',
      identifies: 'none',
      notes: 'Rare labels become opaque.',
    },
  ],
}

describe('smoke helpers', () => {
  it('maps a path to its parent column, its JSON path and its kept inner paths', () => {
    expect(parentColumn('data.ears[].transducer')).toBe('data')
    expect(jsonExtractPath('data.ears[].transducer')).toBe('$.ears[*].transducer')
    expect(jsonExtractPath('member_slugs_json[]')).toBe('$[*]')
    expect(jsonExtractPath('data')).toBe('$')
    expect(innerKeepPaths(map, 'doc', 'data').map((item) => item.path)).toEqual(['data.kept'])
  })

  it('checks guards and an empty schema', async () => {
    expect(matchesFakeFormat('phone', '+15555550100')).toBe(true)
    expect(matchesFakeFormat('nope', 'x')).toBe(false)
    const sql: string[] = []
    const conn: SqlConn = {
      host: '127.0.0.1',
      query: async (statement) => {
        sql.push(statement)
        if (statement.includes('GROUP BY')) return [{ v: 'abcdef12', n: 1 }]
        if (statement.includes('note')) return [{ v: 'short' }]
        if (statement.includes('COUNT(*)') && statement.includes('typeorm'))
          return [{ n: 1, ts: '1' }]
        if (statement.includes('MAX(`timestamp`)')) return [{ ts: '1' }]
        if (statement.includes('TABLE_NAME')) {
          return ['doc', 'note', 'label', 'express_session', 'rate_limit_hit'].map((name) => ({
            name,
          }))
        }
        if (statement.includes('COUNT(*)')) return [{ n: 0 }]
        return []
      },
    }
    await assertGuards(conn, map.entries)
    await schemaCheck(conn, map, '1')
  })
})
