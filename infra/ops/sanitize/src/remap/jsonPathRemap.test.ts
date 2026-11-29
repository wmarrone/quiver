import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { countedConn } from '../testSetup/pagedSql.js'
import { jsonPathRemap, relativeSegments, rewriteAtPath } from './jsonPathRemap.js'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'quiver_surrogate', identifies: 'none', notes: 'fixture', ...partial }
}

describe('json path remap', () => {
  const ids = new Map<string, Map<string, string>>([
    ['location', new Map([['10', '2']])],
    ['org', new Map([['10', '3']])],
    ['operating_unit', new Map([['4', '8']])],
  ])
  const lookup = (domain: string, oldId: string) => ids.get(domain)?.get(oldId)

  it('splits map paths into segments', () => {
    expect(relativeSegments('member_slugs_json[]')).toEqual([{ name: '', array: true }])
    expect(relativeSegments('working_snapshot.units[].slug')).toEqual([
      { name: 'units', array: true },
      { name: 'slug', array: false },
    ])
    expect(relativeSegments('payload.groupSlug')).toEqual([{ name: 'groupSlug', array: false }])
    expect(relativeSegments('payload')).toEqual([])
  })

  it('rewrites slugs, ids, and scope keys, and fails closed', () => {
    const slugs = new Map([['abcdefghijklmnopqrstuvwx', '95c405b0967757595f051ee3']])
    const rewritten = rewriteAtPath(
      ['abcdefghijklmnopqrstuvwx', 'dangling-slug'],
      'member_slugs_json[]',
      (leaf) => {
        if (typeof leaf !== 'string') throw new Error('wrong json type grant.member_slugs_json[]')
        return slugs.get(leaf) ?? `fresh-${leaf}`
      },
      'grant.member_slugs_json[]',
    )
    expect(rewritten).toEqual(['95c405b0967757595f051ee3', 'fresh-dangling-slug'])
    const doc = {
      units: [
        { slug: 'keep-me', locationId: 10, scopeKey: 'org:10:loc:10', operatingUnitId: null },
      ],
    }
    const next = rewriteAtPath(
      doc,
      'working_snapshot.units[].locationId',
      (leaf) => {
        if (typeof leaf !== 'number')
          throw new Error('wrong json type vcp.working_snapshot.units[].locationId')
        const mapped = lookup('location', String(leaf))
        if (mapped === undefined)
          throw new Error('dangling id vcp.working_snapshot.units[].locationId')
        return Number(mapped)
      },
      'vcp.working_snapshot.units[].locationId',
    ) as { units: Array<{ locationId: number; scopeKey: string }> }
    expect(next.units[0]?.locationId).toBe(2)
    expect(next.units[0]?.scopeKey).toBe('org:10:loc:10')
    expect(() =>
      rewriteAtPath(
        { units: [{ locationId: 424242 }] },
        'working_snapshot.units[].locationId',
        () => {
          throw new Error('dangling id vcp_plan_revision.working_snapshot.units[].locationId')
        },
        'vcp_plan_revision.working_snapshot.units[].locationId',
      ),
    ).toThrow(/dangling id vcp_plan_revision.working_snapshot.units\[\].locationId/)
    expect(() =>
      rewriteAtPath(
        { groupSlug: 4 },
        'payload.groupSlug',
        () => {
          throw new Error('wrong json type frozen.payload.groupSlug')
        },
        'frozen.payload.groupSlug',
      ),
    ).toThrow(/wrong json type frozen.payload.groupSlug/)
    const missing = rewriteAtPath(
      { other: 1 },
      'payload.groupSlug',
      (leaf) => leaf,
      'frozen.payload.groupSlug',
    )
    expect(missing).toEqual({ other: 1 })
    const nulled = rewriteAtPath(
      { groupSlug: null },
      'payload.groupSlug',
      () => 'x',
      'frozen.payload.groupSlug',
    )
    expect(nulled).toEqual({ groupSlug: null })
    const nested = rewriteAtPath(
      { group: { slug: 'a' } },
      'payload.group.slug',
      (leaf) => `${leaf}-2`,
      't.payload.group.slug',
    )
    expect(nested).toEqual({ group: { slug: 'a-2' } })
    expect(rewriteAtPath({ whole: true }, 'payload', (leaf) => leaf, 't.payload')).toEqual({
      whole: true,
    })
    expect(
      rewriteAtPath(
        [null, 'a'],
        'member_slugs_json[]',
        (leaf) => leaf,
        'grant.member_slugs_json[]',
      ),
    ).toEqual([null, 'a'])
    expect(() =>
      rewriteAtPath(null, 'payload.groupSlug', (leaf) => leaf, 't.payload.groupSlug'),
    ).toThrow(/wrong json type/)
    expect(() =>
      rewriteAtPath([], 'payload.groupSlug', (leaf) => leaf, 't.payload.groupSlug'),
    ).toThrow(/wrong json type/)
    expect(() =>
      rewriteAtPath(4, 'payload.groupSlug', (leaf) => leaf, 't.payload.groupSlug'),
    ).toThrow(/wrong json type/)
    expect(() =>
      rewriteAtPath(4, 'member_slugs_json[]', (leaf) => leaf, 'grant.member_slugs_json[]'),
    ).toThrow(/wrong json type/)
  })

  it('reads id and slug maps and rejects a bad document', async () => {
    const calls: string[] = []
    const rows: unknown[][] = []
    const conn: SqlConn = {
      async query(sql: string) {
        calls.push(sql)
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('_sanitize_idmap')) return [[{ k: 10, v: 2 }], []]
        if (sql.includes('_sanitize_slugmap'))
          return [[{ k: 'old-slug-value-0000000000', v: 'new-slug-value-0000000000' }], []]
        if (sql.startsWith('SELECT `id`')) return [[{ id: 1, doc: { locationId: 10 } }], []]
        return [rows, []]
      },
    }
    await jsonPathRemap(
      countedConn(conn),
      [
        entry({
          table: 'vcp_plan_revision',
          path: 'working_snapshot.units[].locationId',
          action: 'structural_remap',
          remap_format: 'surrogate_int',
          remap_domain: 'location',
        }),
      ],
      'appendix-test-pepper',
      'run',
    )
    expect(calls.some((sql) => sql.includes('CAST(? AS JSON)'))).toBe(true)
    const bad: SqlConn = {
      async query(sql: string) {
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('_sanitize_')) return [[], []]
        if (sql.startsWith('SELECT `id`')) return [[{ id: 1, doc: '{' }], []]
        return [[], []]
      },
    }
    await expect(
      jsonPathRemap(
        countedConn(bad),
        [
          entry({
            table: 'grant',
            path: 'member_slugs_json[]',
            action: 'structural_remap',
            remap_format: 'slug',
            remap_domain: 'marketing_support_list_membership',
          }),
        ],
        'appendix-test-pepper',
        'run',
      ),
    ).rejects.toThrow(/unparseable json grant\.member_slugs_json$/)
    const bytes = Uint8Array.from(Buffer.from('["old-slug-value-0000000000"]'))
    const buffered: SqlConn = {
      async query(sql: string) {
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('_sanitize_slugmap')) return [[], []]
        if (sql.includes('_sanitize_idmap')) return [[], []]
        if (sql.startsWith('SELECT `id`')) return [[{ id: 1, doc: bytes }], []]
        return [[], []]
      },
    }
    await jsonPathRemap(
      countedConn(buffered),
      [
        entry({
          table: 'grant',
          path: 'member_slugs_json[]',
          action: 'structural_remap',
          remap_format: 'slug',
          remap_domain: 'marketing_support_list_membership',
        }),
      ],
      'appendix-test-pepper',
      'run',
    )
    await expect(
      jsonPathRemap(
        countedConn(conn),
        [
          entry({
            table: 't',
            path: 'payload.x',
            action: 'structural_remap',
            remap_format: 'run_id',
          }),
        ],
        'appendix-test-pepper',
        'run',
      ),
    ).rejects.toThrow(/json remap format run_id/)
    const leaves: SqlConn = {
      async query(sql: string) {
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('_sanitize_idmap')) return [[{ k: '10', v: '2' }], []]
        if (sql.includes('_sanitize_slugmap'))
          return [[{ k: 'known-slug-known-slug-kno', v: 'mapped-slug-mapped-slug-' }], []]
        if (sql.includes('`member_slugs_json`'))
          return [[{ id: 1, doc: ['known-slug-known-slug-kno', 'other-slug-other-slug-oth'] }], []]
        if (sql.includes('`working_snapshot`'))
          return [[{ id: 1, doc: { units: [{ scopeKey: 'org:10', locationId: 10 }] } }], []]
        return [[], []]
      },
    }
    await jsonPathRemap(
      countedConn(leaves),
      [
        entry({
          table: 'grant',
          path: 'member_slugs_json[]',
          action: 'structural_remap',
          remap_format: 'slug',
          remap_domain: 'marketing_support_list_membership',
        }),
        entry({
          table: 'bare',
          path: 'member_slugs_json[]',
          action: 'structural_remap',
          remap_format: 'slug',
        }),
        entry({
          table: 'vcp_plan_revision',
          path: 'working_snapshot.units[].scopeKey',
          action: 'structural_remap',
          remap_format: 'scope_key',
        }),
        entry({
          table: 'vcp_plan_revision',
          path: 'working_snapshot.units[].locationId',
          action: 'structural_remap',
          remap_format: 'surrogate_int',
          remap_domain: 'location',
        }),
      ],
      'appendix-test-pepper',
      'run',
    )
    const badLeaf: SqlConn = {
      async query(sql: string) {
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('_sanitize_')) return [[], []]
        if (sql.startsWith('SELECT `id`')) return [[{ id: 1, doc: [1] }], []]
        return [[], []]
      },
    }
    await expect(
      jsonPathRemap(
        countedConn(badLeaf),
        [
          entry({
            table: 'grant',
            path: 'member_slugs_json[]',
            action: 'structural_remap',
            remap_format: 'slug',
            remap_domain: 'marketing_support_list_membership',
          }),
        ],
        'appendix-test-pepper',
        'run',
      ),
    ).rejects.toThrow(/wrong json type grant.member_slugs_json\[\]/)
    const badInt: SqlConn = {
      async query(sql: string) {
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('_sanitize_idmap')) return [[{ k: '10', v: '2' }], []]
        if (sql.includes('_sanitize_slugmap')) return [[], []]
        if (sql.startsWith('SELECT `id`'))
          return [[{ id: 1, doc: { units: [{ locationId: 99, scopeKey: 4 }] } }], []]
        return [[], []]
      },
    }
    await expect(
      jsonPathRemap(
        countedConn(badInt),
        [
          entry({
            table: 'vcp_plan_revision',
            path: 'working_snapshot.units[].locationId',
            action: 'structural_remap',
            remap_format: 'surrogate_int',
            remap_domain: 'location',
          }),
        ],
        'appendix-test-pepper',
        'run',
      ),
    ).rejects.toThrow(/dangling id vcp_plan_revision.working_snapshot.units\[\].locationId/)
    await expect(
      jsonPathRemap(
        countedConn(badInt),
        [
          entry({
            table: 'vcp_plan_revision',
            path: 'working_snapshot.units[].scopeKey',
            action: 'structural_remap',
            remap_format: 'scope_key',
          }),
        ],
        'appendix-test-pepper',
        'run',
      ),
    ).rejects.toThrow(/wrong json type vcp_plan_revision.working_snapshot.units\[\].scopeKey/)
    const fraction: SqlConn = {
      async query(sql: string) {
        if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
        if (sql.includes('_sanitize_')) return [[], []]
        if (sql.startsWith('SELECT `id`'))
          return [[{ id: 1, doc: { units: [{ locationId: 1.5 }] } }], []]
        return [[], []]
      },
    }
    await expect(
      jsonPathRemap(
        countedConn(fraction),
        [
          entry({
            table: 'vcp_plan_revision',
            path: 'working_snapshot.units[].locationId',
            action: 'structural_remap',
            remap_format: 'surrogate_int',
            remap_domain: 'location',
          }),
        ],
        'appendix-test-pepper',
        'run',
      ),
    ).rejects.toThrow(/wrong json type/)
    await expect(
      jsonPathRemap(
        countedConn(leaves),
        [
          entry({
            table: 'vcp_plan_revision',
            path: 'working_snapshot.units[].scopeKey',
            action: 'structural_remap',
          }),
        ],
        'appendix-test-pepper',
        'run',
      ),
    ).rejects.toThrow(/json remap format missing/)
  })
})
