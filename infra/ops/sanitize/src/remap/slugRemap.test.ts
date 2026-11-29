import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { LiveSchema, SqlConn } from '../schema-coverage/liveSchema.js'
import { isCount, isTransactionStatement } from '../testSetup/pagedSql.js'
import {
  assignSlugValues,
  chooseSlug,
  isFakeFree,
  newSlug,
  ownerFor,
  pepperSlugHash,
  slugDomain,
  SLUGMAP_SQL,
  slugRemap,
  type SlugRow,
} from './slugRemap.js'

const pepper = 'appendix-test-pepper'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'quiver_surrogate', identifies: 'none', notes: 'fixture', ...partial }
}

describe('slug remap', () => {
  it('reproduces the appendix slug and ignores the column name', () => {
    expect(newSlug(pepper, 'auth_domain', 'abcdefghijklmnopqrstuvwx')).toBe(
      '95c405b0967757595f051ee3',
    )
    expect(pepperSlugHash(pepper)('auth_domain', 'abcdefghijklmnopqrstuvwx', 1)).not.toBe(
      '95c405b0967757595f051ee3',
    )
    const column = entry({
      table: 'vcp_plan_frozen_month',
      column: 'unit_slug',
      action: 'structural_remap',
      remap_format: 'slug',
      remap_domain: 'vcp_plan_unit',
    })
    expect(slugDomain(column)).toBe('vcp_plan_unit')
    expect(
      slugDomain(
        entry({
          table: 'auth_domain',
          column: 'slug',
          action: 'structural_remap',
          remap_format: 'slug',
        }),
      ),
    ).toBe('auth_domain')
    expect(() => slugDomain(entry({ table: 't', column: 'name', action: 'keep' }))).toThrow(
      /slug domain missing t.name/,
    )
    expect(() => slugDomain(entry({ table: 't', path: 'payload.slug', action: 'keep' }))).toThrow(
      /slug domain missing t.payload.slug/,
    )
    expect(() => slugDomain(entry({ table: 't', action: 'delete_rows' }))).toThrow(
      /slug domain missing t\./,
    )
    expect(() => ownerFor('missing', [])).toThrow(/slug owner missing missing/)
  })

  it('retries a collision and keeps a known assignment', () => {
    const hash = (_domain: string, _old: string, counter?: number) =>
      counter === undefined ? 'aaaaaaaaaaaaaaaaaaaaaaaa' : 'b'.repeat(24)
    expect(chooseSlug('auth_domain', 'old', () => false, hash)).toBe('aaaaaaaaaaaaaaaaaaaaaaaa')
    expect(chooseSlug('auth_domain', 'old', (fake) => fake.startsWith('a'), hash)).toBe(
      'b'.repeat(24),
    )
    expect(() => chooseSlug('auth_domain', 'old', () => true, hash)).toThrow(/retries exhausted/)
    const occupancy = new Map<string, string>([['org-1\u0000aaaaaaaaaaaaaaaaaaaaaaaa', 'other']])
    expect(isFakeFree('aaaaaaaaaaaaaaaaaaaaaaaa', 'mine', ['org-1'], true, occupancy)).toBe(false)
    expect(isFakeFree('aaaaaaaaaaaaaaaaaaaaaaaa', 'other', ['org-1'], true, occupancy)).toBe(true)
    expect(isFakeFree('cccccccccccccccccccccccc', 'mine', ['org-1'], true, occupancy)).toBe(true)
    expect(isFakeFree('aaaaaaaaaaaaaaaaaaaaaaaa', 'mine', [], false, occupancy)).toBe(true)
    expect(isFakeFree('cccccccccccccccccccccccc', 'mine', [], true, occupancy)).toBe(true)
    const rows: SlugRow[] = [
      { id: '1', slug: 'one', tuples: [''] },
      { id: '2', slug: 'two', tuples: [''] },
      { id: '3', slug: 'one', tuples: [''] },
    ]
    const known = new Map([['one', 'a'.repeat(24)]])
    const assigned = assignSlugValues('auth_domain', rows, hash, true, known, new Map())
    expect(assigned.get('one')).toBeUndefined()
    expect(assigned.get('two')).toBe('b'.repeat(24))
    const owner = ownerFor('vcp_plan_unit', [
      columnish('vcp_plan_frozen_month', 'unit_slug', 'vcp_plan_unit'),
      columnish('vcp_plan_unit', 'slug', 'vcp_plan_unit'),
    ])
    expect(owner?.table).toBe('vcp_plan_unit')
    expect(
      ownerFor('solo', [columnish('solo', 'activation_destination_slug', 'solo')])?.column,
    ).toBe('activation_destination_slug')
  })

  it('writes the owner and a copy through the slug map', async () => {
    const schema: LiveSchema = {
      columns: [],
      indexes: [
        { table: 'auth_domain', indexName: 'PRIMARY', column: 'id', nonUnique: false, seq: 1 },
        { table: 'auth_domain', indexName: 'UQ', column: 'slug', nonUnique: false, seq: 1 },
      ],
      foreignKeys: [],
      triggers: [],
    }
    const calls: string[] = []
    const duplicates = [
      { id: 1, slug: 'abcdefghijklmnopqrstuvwx' },
      { id: 2, slug: 'abcdefghijklmnopqrstuvwx' },
    ]
    const conn: SqlConn = {
      async query(sql: string, params?: unknown[]) {
        calls.push(sql)
        if (sql.includes('_sanitize_clone_watermark')) return [[{ run_id: 'run' }], []]
        if (isTransactionStatement(sql)) return [[], []]
        if (isCount(sql)) return [[{ n: sql.includes('`auth_domain`') ? 2 : 0 }], []]
        if (sql.includes('FROM `auth_domain` WHERE `id` >')) {
          const after = Number(params?.[0])
          return [duplicates.filter((row) => row.id > after).slice(0, 1), []]
        }
        if (sql.startsWith('SELECT DISTINCT')) return [[{ slug: 'not-in-the-map' }], []]
        return [[], []]
      },
    }
    await slugRemap(
      conn,
      schema,
      [
        entry({
          table: 'auth_domain',
          column: 'slug',
          action: 'structural_remap',
          remap_format: 'slug',
        }),
        entry({
          table: 'copy',
          column: 'unit_slug',
          action: 'structural_remap',
          remap_format: 'slug',
          remap_domain: 'auth_domain',
        }),
        entry({ table: 'other', column: 'slug', action: 'structural_remap', remap_format: 'slug' }),
      ],
      pepper,
      'run',
      undefined,
      1,
    )
    expect(calls.some((sql) => sql.includes('_sanitize_slugmap'))).toBe(true)
    expect(calls.some((sql) => sql.includes('COLLATE utf8mb4_bin'))).toBe(true)
    expect(calls.some((sql) => sql.includes('UPDATE `copy`'))).toBe(true)
    // The owner is written by one join after its pages, not by a CASE statement per page.
    expect(calls.filter((sql) => sql.startsWith('UPDATE `auth_domain`'))).toHaveLength(1)
    expect(calls.some((sql) => sql.includes('CASE'))).toBe(false)
    // The map column is binary itself, so the join needs no COLLATE on the map side.
    expect(SLUGMAP_SQL).toContain('`old_slug` CHAR(24) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin')
    expect(calls.some((sql) => sql.includes('m.old_slug COLLATE'))).toBe(false)
  })
})

function columnish(table: string, column: string, domain: string): MapEntry {
  return entry({
    table,
    column,
    action: 'structural_remap',
    remap_format: 'slug',
    remap_domain: domain,
  })
}
