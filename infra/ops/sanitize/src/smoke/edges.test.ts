import { describe, expect, it } from 'vitest'
import type { MapEntry, MapFile } from '../map/mapSchema.js'
import type { LiveSchema } from '../schema-coverage/liveSchema.js'
import type { SqlConn } from '../sqlConn.js'
import { assertGuards } from './guardSmoke.js'
import { assertPracticeWalk, capturePracticeWalk, collectAudiogramNumbers } from './practiceWalk.js'
import { schemaCheck } from './schemaCheck.js'
import {
  assertDobShape,
  assertFakeValue,
  assertRewrittenDomain,
  assertSmokeRules,
  assertStoredZip3,
  captureSmokePreimage,
} from './smokeRules.js'

const note = 'fixture note for a smoke edge'
function idSchema(tables: readonly string[]): LiveSchema {
  return {
    columns: [],
    indexes: tables.map((table) => ({
      table,
      indexName: 'PRIMARY',
      column: 'id',
      nonUnique: false,
      seq: 1,
    })),
    foreignKeys: [],
    triggers: [],
  }
}

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'operational_metadata', identifies: 'none', notes: note, ...partial }
}

describe('smoke edges', () => {
  it('rejects bad dates, zips, fakes, and domains', () => {
    expect(() => assertDobShape('1936-03-20', '2026-03-15')).toThrow(/date_of_birth/)
    expect(() => assertDobShape('1930-01-01', '2026-03-15')).toThrow(/date_of_birth/)
    expect(() => assertDobShape('1936-06-01', '2026-06-15')).toThrow(/date_of_birth/)
    assertDobShape('1936-01-01', '2026-03-15')
    assertStoredZip3(null, 1)
    expect(() => assertStoredZip3('43215', 50000)).toThrow(/postal_code/)
    expect(() => assertStoredZip3('432', 100)).toThrow(/postal_code/)
    assertStoredZip3('000', undefined)
    expect(() => assertFakeValue('phone', '555')).toThrow(/phone/)
    expect(() => assertRewrittenDomain('clinic.example.org', 'cognito_native', 0, 0)).toThrow(
      /auth_domain/,
    )
  })

  it('fails a changed JSON path and a short guard value', async () => {
    const map: MapFile = {
      map_version: 5,
      entries: [
        entry({ table: 'doc', column: 'state', action: 'keep' }),
        entry({ table: 'doc', path: 'data.kept', action: 'keep' }),
        entry({ table: 'doc', path: 'data.changed', action: 'scrub_fake', fake_format: 'opaque' }),
        entry({ table: 'label', column: 'name', action: 'keep', guard: 'min_count_5_or_fake' }),
        entry({ table: 'note', column: 'body', action: 'keep', guard: 'redact_error_line_200' }),
      ],
    }
    let pathReads = 0
    const conn: SqlConn = {
      host: '127.0.0.1',
      query: async (sql) => {
        if (sql.includes('JSON_EXTRACT')) {
          pathReads += 1
          return [{ id: 1, value: pathReads === 1 ? '"kept"' : '"other"' }]
        }
        if (sql.includes('`state`')) return [{ id: 1, value: 'OH' }]
        if (sql.includes('_sanitize_idmap')) return []
        if (sql.includes('GROUP BY'))
          return [
            { v: 'abcdef12', n: 1 },
            { v: '', n: 1 },
            { v: null, n: 6 },
          ]
        if (sql.includes('note'))
          return [
            { v: 'x'.repeat(201) },
            { v: 'https://example.invalid/a?' },
            { v: '1234567' },
            { v: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' },
            { v: null },
          ]
        return []
      },
    }
    const image = await captureSmokePreimage(conn, map, idSchema(['doc']), null)
    await expect(
      assertSmokeRules({
        conn,
        map,
        asOf: '2026-03-15',
        populations: {},
        preimage: image,
        sampleLimit: null,
      }),
    ).rejects.toThrow(/data.kept/)
    await expect(assertGuards(conn, map.entries)).rejects.toThrow(/note.body/)
  })

  it('walks a string audiogram and refuses a changed name or count', async () => {
    expect(collectAudiogramNumbers('{"frequencyHz":250}')).toEqual([])
    const walked = await capturePracticeWalk({
      host: '127.0.0.1',
      query: async (sql) => {
        if (sql.includes('GROUP BY')) return [{ org_id: 3, n: '2' }]
        if (sql.includes('COUNT(*)')) return [{ n: '1' }]
        return [{ id: 8, data: '{"frequencyHz":250,"levelDb":10}', given_name: null }]
      },
    })
    expect(walked.rows[0]?.givenName).toBe('')
    await expect(
      capturePracticeWalk({
        host: '127.0.0.1',
        query: async (sql) => (sql.includes('GROUP BY') ? [{ org_id: 3, n: 1 }] : []),
      }),
    ).rejects.toThrow(/no practice-walk row/)
    await expect(
      assertPracticeWalk(
        {
          host: '127.0.0.1',
          query: async (sql) => (sql.includes('COUNT(*)') ? [{ n: 2 }] : []),
        },
        walked,
      ),
    ).rejects.toThrow(/cdr_patient_measure count/)
    await expect(
      assertPracticeWalk(
        {
          host: '127.0.0.1',
          query: async (sql) => {
            if (sql.includes('COUNT(*)')) return [{ n: 1 }]
            if (sql.includes('_sanitize_idmap')) return [{}]
            return []
          },
        },
        walked,
      ),
    ).rejects.toThrow(/cdr_patient_measure.id/)
    await expect(
      assertPracticeWalk(
        {
          host: '127.0.0.1',
          query: async (sql) => {
            if (sql.includes('COUNT(*)')) return [{ n: 1 }]
            if (sql.includes('_sanitize_idmap')) return [{ new_id: 8 }]
            return [{ data: { frequencyHz: 250, levelDb: 10 }, given_name: '' }]
          },
        },
        walked,
      ),
    ).rejects.toThrow(/given_name/)
  })

  it('reaches the zip, auto-increment, and sample-limit checks', async () => {
    const quiet: SqlConn = {
      host: '127.0.0.1',
      query: async (sql) => (sql.includes('AUTO_INCREMENT') ? [{ n: 9 }] : [{ n: 1, value: '' }]),
    }
    const zipMap: MapFile = {
      map_version: 5,
      entries: [
        entry({
          table: 'patient',
          column: 'postal_code',
          action: 'keep',
          generalize: 'zip3_min_pop',
        }),
      ],
    }
    await expect(
      assertSmokeRules({
        conn: quiet,
        map: zipMap,
        asOf: '2026-03-15',
        populations: {},
        preimage: { bytes: {}, paths: {} },
        sampleLimit: 1,
      }),
    ).rejects.toThrow(/postal_code/)
    const idMap: MapFile = {
      map_version: 5,
      entries: [entry({ table: 'widget', column: 'id', action: 'structural_remap' })],
    }
    await expect(
      assertSmokeRules({
        conn: quiet,
        map: idMap,
        asOf: '2026-03-15',
        populations: {},
        preimage: { bytes: {}, paths: {} },
        sampleLimit: -1,
      }),
    ).rejects.toThrow(/AUTO_INCREMENT/)
    // A table whose id has no AUTO_INCREMENT counter (a one-row latch) is skipped, not failed.
    const latch: SqlConn = {
      host: '127.0.0.1',
      query: async (sql) => (sql.includes('AUTO_INCREMENT') ? [{ n: null }] : [{ n: 1 }]),
    }
    await assertSmokeRules({
      conn: latch,
      map: idMap,
      asOf: '2026-03-15',
      populations: {},
      preimage: { bytes: {}, paths: {} },
      sampleLimit: -1,
    }).catch((error: unknown) => {
      expect(String(error)).toMatch(/sample limit/)
    })
    await expect(
      assertSmokeRules({
        conn: { host: '127.0.0.1', query: async () => [] },
        map: { map_version: 5, entries: [] },
        asOf: '2026-03-15',
        populations: {},
        preimage: { bytes: {}, paths: {} },
        sampleLimit: -1,
      }),
    ).rejects.toThrow(/sample limit/)
  })

  it('names the schema table that failed', async () => {
    const map: MapFile = {
      map_version: 5,
      entries: [
        entry({ table: 'patient', column: 'id', action: 'keep' }),
        entry({ table: 'session_row', action: 'delete_rows' }),
      ],
    }
    const script = (rows: unknown[][]): SqlConn => {
      let n = 0
      return { host: '127.0.0.1', query: async () => rows[n++] ?? [] }
    }
    await expect(
      schemaCheck(script([[{ n: 1n, ts: '1' }], [{ name: 'patient' }]]), map, '9'),
    ).rejects.toThrow(/timestamp/)
    await expect(
      schemaCheck(script([[{ n: '1', ts: '1' }], [{ name: 'session_row' }]]), map, '1'),
    ).rejects.toThrow(/patient/)
    await expect(
      schemaCheck(
        script([[{ n: 1, ts: '1' }], [{ name: 'patient' }, { name: 'session_row' }]]),
        map,
        '1',
      ),
    ).rejects.toThrow(/express_session/)
    await expect(
      schemaCheck(
        script([
          [{ n: 1, ts: '1' }],
          [{ name: 'patient' }, { name: 'session_row' }, { name: 'express_session' }],
        ]),
        map,
        '1',
      ),
    ).rejects.toThrow(/rate_limit_hit/)
    await expect(
      schemaCheck(
        script([
          [{ n: 1, ts: '1' }],
          [{ name: 'patient' }, { name: 'express_session' }, { name: 'rate_limit_hit' }],
        ]),
        map,
        '1',
      ),
    ).rejects.toThrow(/session_row count=0/)
    await expect(
      schemaCheck(
        script([
          [{ n: 1, ts: '1' }],
          [
            { name: 'patient' },
            { name: 'session_row' },
            { name: 'express_session' },
            { name: 'rate_limit_hit' },
          ],
          [{ n: 2 }],
        ]),
        map,
        '1',
      ),
    ).rejects.toThrow(/session_row count=1/)
  })
})
