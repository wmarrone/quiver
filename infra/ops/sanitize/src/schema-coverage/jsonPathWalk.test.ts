import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadMap } from '../map/loadMap.js'
import type { MapEntry } from '../map/mapSchema.js'
import {
  jsonPathWalk,
  jsonSelectSql,
  parentColumn,
  parseJsonCell,
  pathIsCovered,
  walkDocument,
  type StreamConn,
} from './jsonPathWalk.js'
import type { SqlRow } from './liveSchema.js'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'operational_metadata', identifies: 'none', notes: 'fixture', ...partial }
}

const entries: MapEntry[] = [
  entry({ table: 'cdr_patient_measure', column: 'data', action: 'keep' }),
  entry({ table: 'cdr_patient_measure', path: 'data.ears[].transducer', action: 'keep' }),
  entry({ table: 'cdr_patient_measure', path: 'data.payload', action: 'secrets_null' }),
  entry({
    table: 'cdr_patient_measure',
    path: 'data.measurementConditions',
    action: 'keep',
    guard: 'open_map_scalars_or_short_codes',
  }),
  entry({ table: 'grant', column: 'member_slugs_json', action: 'keep' }),
  entry({
    table: 'grant',
    path: 'member_slugs_json[]',
    action: 'structural_remap',
    remap_format: 'slug',
  }),
  entry({ table: 'skip', column: 'blob', action: 'secrets_null' }),
  entry({ table: 'skip', path: 'blob.hidden', action: 'keep' }),
]

function stream(rows: SqlRow[][]): StreamConn & { sql: string[] } {
  const sql: string[] = []
  return {
    sql,
    streamQuery(text: string) {
      sql.push(text)
      const page = rows.shift() ?? []
      return (async function* () {
        for (const row of page) yield row
      })()
    },
  }
}

describe('json path walk', () => {
  it('names the parent column and builds a streamed select', () => {
    expect(parentColumn('member_slugs_json[]')).toBe('member_slugs_json')
    expect(parentColumn('data.ears[].transducer')).toBe('data')
    expect(parentColumn('alone')).toBe('alone')
    expect(jsonSelectSql('cdr_patient_measure', 'data')).toBe(
      'SELECT CAST(`data` AS CHAR) AS doc FROM `cdr_patient_measure` WHERE `data` IS NOT NULL',
    )
    expect(jsonSelectSql('cdr_patient_measure', 'data')).not.toContain('DISTINCT')
  })

  it('allows mapped paths and prefixes only', () => {
    const mapped = new Set(['data.ears[].transducer', 'data.payload'])
    expect(pathIsCovered('data.ears[].transducer', mapped)).toBe(true)
    expect(pathIsCovered('data.ears', mapped)).toBe(true)
    expect(pathIsCovered('data.ears[]', mapped)).toBe(true)
    expect(pathIsCovered('data.other', mapped)).toBe(false)
  })

  it('fails a surprise key and does not enter secrets or open maps', () => {
    const seen = new Set<string>()
    const mapped = new Set(entries.flatMap((item) => (item.path ? [item.path] : [])))
    const stopped = new Set(['data.payload', 'data.measurementConditions'])
    expect(() =>
      walkDocument(
        {
          ears: [{ transducer: 'air', surprise: 1 }],
          payload: { secret: 'hide' },
          measurementConditions: { fresh: 1 },
        },
        'data',
        seen,
        mapped,
        stopped,
        'cdr_patient_measure',
      ),
    ).toThrow(/unmapped json path cdr_patient_measure.data.ears\[\].surprise/)
    const clean = new Set<string>()
    walkDocument(
      {
        ears: [{ transducer: 'air' }],
        payload: { secret: 'hide' },
        measurementConditions: { fresh: 1 },
      },
      'data',
      clean,
      mapped,
      stopped,
      'cdr_patient_measure',
    )
    expect([...clean]).not.toContain('data.payload.secret')
    expect([...clean]).not.toContain('data.measurementConditions.fresh')
  })

  it('walks a root array and ignores scalar cells', () => {
    const seen = new Set<string>()
    walkDocument(
      ['abc'],
      'member_slugs_json',
      seen,
      new Set(['member_slugs_json[]']),
      new Set(),
      'grant',
    )
    expect(seen.has('member_slugs_json[]')).toBe(true)
    const skipped = new Set<string>()
    walkDocument(4, 'data', skipped, new Set(), new Set(), 't')
    expect(skipped.size).toBe(0)
  })

  it('parses text and buffers and rejects junk', () => {
    expect(parseJsonCell('{"a":1}', 't', 'c')).toEqual({ a: 1 })
    expect(parseJsonCell(Uint8Array.from(Buffer.from('[]')), 't', 'c')).toEqual([])
    expect(parseJsonCell({ a: 1 }, 't', 'c')).toEqual({ a: 1 })
    expect(() => parseJsonCell('not-json', 't', 'c')).toThrow(/unparseable json t.c/)
    expect(parseJsonCell('not-json', 'noah_es_event', 'reference_ids_json')).toBeNull()
  })

  it('accepts unknown numeric keys and rejects any other child', () => {
    const mapped = new Set(['doc.bag', 'doc.bag.monthKeys[]'])
    const numeric = new Set(['doc.bag'])
    const document = {
      bag: { freshKey: 4, series: [1, 0], monthKeys: ['2026-1'] },
      side: { name: 'outside' },
    }
    const seen = new Set<string>()
    expect(() =>
      walkDocument(document, 'doc', seen, mapped, new Set(), 'fixture', numeric),
    ).toThrow(/unmapped json path fixture\.doc\.side/)
    const kept = new Set<string>()
    walkDocument(
      { bag: { freshKey: 4, series: [1, 0], monthKeys: ['2026-1'] } },
      'doc',
      kept,
      mapped,
      new Set(),
      'fixture',
      numeric,
    )
    expect(kept.has('doc.bag.freshKey')).toBe(true)
    expect(kept.has('doc.bag.monthKeys[]')).toBe(true)
    const rejects: Array<{ child: unknown; token: string }> = [
      { child: 'not-a-count', token: 'not-a-count' },
      { child: true, token: 'true' },
      { child: null, token: 'null' },
      { child: { nested: 1 }, token: 'nested' },
      { child: [1, 'mixed'], token: 'mixed' },
    ]
    for (const item of rejects) {
      let message = ''
      try {
        walkDocument(
          { bag: { label: item.child } },
          'doc',
          new Set(),
          mapped,
          new Set(),
          'fixture',
          numeric,
        )
      } catch (error) {
        message = error instanceof Error ? error.message : ''
      }
      expect(message).toMatch(/numeric object value fixture\.doc\.bag\.label/)
      expect(message).not.toContain(item.token)
    }
    let root = ''
    try {
      walkDocument('leak-me', 'bag', new Set(), new Set(), new Set(), 'fixture', new Set(['bag']))
    } catch (error) {
      root = error instanceof Error ? error.message : ''
    }
    expect(root).toBe('numeric object expected fixture.bag')
    expect(root).not.toContain('leak-me')
  })

  it('streams a numeric object and still fails a path outside it', async () => {
    const rules = [
      entry({ table: 'snap', column: 'primitives', action: 'keep' }),
      entry({ table: 'snap', path: 'primitives', action: 'keep', shape: 'numeric_object' }),
      entry({ table: 'snap', path: 'primitives.monthKeys[]', action: 'keep' }),
      entry({ table: 'snap', column: 'label', action: 'keep' }),
      entry({ table: 'snap', path: 'label.name', action: 'keep' }),
    ]
    const ok = stream([[{ doc: '{"freshKey":4,"series":[1,0],"monthKeys":["2026-1"]}' }]])
    const walked = await jsonPathWalk(ok, rules.slice(0, 3))
    expect(walked.paths).toBeGreaterThan(0)
    const outside = stream([
      [{ doc: '{"freshKey":4,"monthKeys":["2026-1"]}' }],
      [{ doc: '{"name":"kept-label","extra":1}' }],
    ])
    await expect(jsonPathWalk(outside, rules)).rejects.toThrow(
      /unmapped json path snap\.label\.extra/,
    )
    const leaked = stream([[{ doc: '"leak-me"' }]])
    await expect(jsonPathWalk(leaked, rules.slice(0, 3))).rejects.toThrow(
      /^numeric object expected snap\.primitives$/,
    )
  })

  it('parses a JSON string once and still throws on malformed text', () => {
    expect(parseJsonCell('"https://example.test"', 'platform_setting', 'value_json')).toBe(
      'https://example.test',
    )
    expect(parseJsonCell('7', 'platform_setting', 'value_json')).toBe(7)
    expect(parseJsonCell('true', 'platform_setting', 'value_json')).toBe(true)
    expect(parseJsonCell('null', 'platform_setting', 'value_json')).toBeNull()
    expect(() => parseJsonCell('https://example.test', 'platform_setting', 'value_json')).toThrow(
      /unparseable json platform_setting\.value_json/,
    )
  })

  it('streams one cursor per keep parent and records elapsed time', async () => {
    const conn = stream([
      [
        {
          doc: {
            ears: [{ transducer: 'air' }],
            payload: { secret: 'x' },
            measurementConditions: { n: 1 },
          },
        },
      ],
      [{ doc: '["slug-a"]' }],
    ])
    const result = await jsonPathWalk(conn, entries)
    expect(conn.sql).toHaveLength(2)
    expect(conn.sql.every((sql) => !sql.includes('DISTINCT'))).toBe(true)
    expect(result.paths).toBeGreaterThan(0)
    expect(result.jsonWalkMs).toBeGreaterThanOrEqual(0)
    const bad = stream([[{ doc: { ears: [{ surprise: true }] } }]])
    await expect(jsonPathWalk(bad, entries)).rejects.toThrow(/data.ears\[\].surprise/)
  })

  it('keeps sample-data measure markers and fails an unknown key', async () => {
    const loaded = loadMap(fileURLToPath(new URL('../../classification-map.yaml', import.meta.url)))
    const document = { source: 'sample-data', stub: true }
    const streamOf = (doc: unknown): StreamConn => ({
      streamQuery(sql: string) {
        const rows =
          sql.includes('FROM `cdr_patient_measure`') && sql.includes('CAST(`data` AS CHAR)')
            ? [{ doc }]
            : []
        return (async function* () {
          for (const row of rows) yield row
        })()
      },
    })
    await jsonPathWalk(streamOf(document), loaded.map.entries)
    expect(document).toEqual({ source: 'sample-data', stub: true })
    await jsonPathWalk(streamOf({ source: 'sample-data', stub: true, foo: 1 }), loaded.map.entries)
  })

  it('still fails an unknown key in Quiver-owned JSON', async () => {
    const scores = [
      entry({ table: 'workflow_response', class: 'phi', action: 'keep' }),
      entry({ table: 'workflow_response', column: 'scores', action: 'keep', unmapped: 'fail' }),
      entry({ table: 'workflow_response', path: 'scores[].name', action: 'keep' }),
    ]
    const bad = stream([[{ doc: [{ name: 'band', extra: 1 }] }]])
    await expect(jsonPathWalk(bad, scores)).rejects.toThrow(
      /unmapped json path workflow_response\.scores\[\]\.extra/,
    )
  })

  it('skips unparseable reference_ids_json and still walks a valid row', async () => {
    const noah = [
      entry({ table: 'noah_es_event', column: 'reference_ids_json', action: 'keep' }),
      entry({ table: 'noah_es_event', path: 'reference_ids_json[].rel', action: 'keep' }),
      entry({
        table: 'noah_es_event',
        path: 'reference_ids_json[].resourceId',
        action: 'scrub_fake',
        fake_format: 'opaque',
      }),
    ]
    const conn = stream([[{ doc: 'not-json' }, { doc: '[{"rel":"patient","resourceId":"abc"}]' }]])
    const result = await jsonPathWalk(conn, noah)
    expect(result.paths).toBeGreaterThan(0)
    const other = stream([[{ doc: 'not-json' }]])
    await expect(jsonPathWalk(other, entries)).rejects.toThrow(
      /unparseable json cdr_patient_measure.data/,
    )
  })

  it('aborts when a mapped child is a scalar or an array of scalars', () => {
    const mapped = new Set(['data.ears[].transducer'])
    expect(() =>
      walkDocument({ ears: 'text' }, 'data', new Set(), mapped, new Set(), 'measure'),
    ).toThrow(/unexpected json type measure\.data\.ears/)
    expect(() =>
      walkDocument({ ears: ['text'] }, 'data', new Set(), mapped, new Set(), 'measure'),
    ).toThrow(/unexpected json type measure\.data\.ears\[\]/)
    const dropped = new Set<string>()
    walkDocument({ ears: 'text' }, 'data', dropped, mapped, new Set(), 'measure', new Set(), true)
    expect(dropped.has('data.ears[].transducer')).toBe(false)
  })
})
