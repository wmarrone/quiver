import { describe, expect, it } from 'vitest'
import type { MapFile } from '../map/mapSchema.js'
import type { LiveSchema } from '../schema-coverage/liveSchema.js'
import type { SqlConn } from '../sqlConn.js'
import {
  assertDobShape,
  assertFakeValue,
  assertRewrittenDomain,
  assertSmokeRules,
  assertStoredZip3,
  captureSmokePreimage,
  sameStoredJson,
} from './smokeRules.js'

describe('smoke rules', () => {
  it('rejects a DOB that is not the first of a month and a five-digit ZIP', () => {
    expect(() => assertDobShape('1936-01-01', '2026-03-15')).not.toThrow()
    expect(() => assertDobShape('1936-03-20', '2026-03-15')).toThrow(/date_of_birth/)
    expect(() => assertStoredZip3('000', 100)).not.toThrow()
    expect(() => assertStoredZip3('100', 100)).toThrow(/postal_code/)
    expect(() => assertStoredZip3('10001', 1_000_000)).toThrow(/postal_code/)
  })

  it('treats reordered json as the same stored value', () => {
    expect(sameStoredJson('{"b":1,"a":2}', '{"a":2,"b":1}')).toBe(true)
    expect(sameStoredJson('1.0', '1')).toBe(true)
    expect(sameStoredJson('{"a":1}', '{"a":2}')).toBe(false)
    expect(sameStoredJson('kept', 'changed')).toBe(false)
    expect(sameStoredJson('{"a":1}', '{"a":1}')).toBe(true)
    expect(sameStoredJson(null, '{"a":1}')).toBe(false)
    expect(sameStoredJson('[1,{"b":1,"a":2}]', '[1,{"a":2,"b":1}]')).toBe(true)
  })

  it('compares a kept json path against the preimage', async () => {
    const map = {
      map_version: 5,
      entries: [
        {
          table: 'doc',
          column: 'model',
          path: 'model.keep',
          action: 'keep',
          semantic_role: 'operational_metadata',
          identifies: 'none',
          notes: 'fixture',
        },
      ],
    } as MapFile
    const conn: SqlConn = {
      host: '127.0.0.1',
      async query(sql: string) {
        if (sql.includes('new_id')) return []
        if (sql.includes('JSON_EXTRACT')) return [{ id: 1, value: '{"a":1}' }]
        return []
      },
    }
    const schema: LiveSchema = {
      columns: [
        {
          table: 'doc',
          column: 'id',
          dataType: 'int',
          columnType: 'int',
          characterMaximumLength: null,
          extra: '',
          nullable: false,
          columnKey: 'PRI',
        },
      ],
      indexes: [{ table: 'doc', indexName: 'PRIMARY', column: 'id', nonUnique: false, seq: 1 }],
      foreignKeys: [],
      triggers: [],
    }
    const image = await captureSmokePreimage(conn, map, schema, 2)
    expect(Object.keys(image.paths)).toHaveLength(1)
    await expect(
      assertSmokeRules({
        conn,
        map: { map_version: 5, entries: [] } as MapFile,
        asOf: '2026-03-15',
        populations: {},
        preimage: { paths: { 'doc\u0000model.keep\u00001': '{"z":1}' } },
        sampleLimit: 2,
      }),
    ).rejects.toThrow(/smoke fail doc.model.keep/)
  })

  it('requires the fake shape and a rewritten auth domain', () => {
    expect(() => assertFakeValue('phone', '+15555557019')).not.toThrow()
    expect(() => assertFakeValue('phone', '555-0100')).toThrow(/phone/)
    expect(() =>
      assertRewrittenDomain('a32779b9e0447cc62a285fe8.example.com', 'cognito_native', 0, 0),
    ).not.toThrow()
    expect(() => assertRewrittenDomain('clinic.example.org', 'oidc', 1, 1)).toThrow(/auth_domain/)
  })
})
