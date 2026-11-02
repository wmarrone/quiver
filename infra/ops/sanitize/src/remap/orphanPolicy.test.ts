import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { LiveSchema, SqlConn } from '../schema-coverage/liveSchema.js'
import { enforceOrphans, type OrphanColumn } from './orphanPolicy.js'

function entry(partial: Partial<MapEntry>): MapEntry {
  return {
    table: 'child',
    column: 'org_id',
    action: 'structural_remap',
    semantic_role: 'quiver_surrogate',
    identifies: 'none',
    notes: 'fixture',
    remap_format: 'surrogate_int',
    remap_domain: 'org',
    ...partial,
  }
}

function column(partial: Partial<MapEntry>, sentinel = false): OrphanColumn {
  return { entry: entry(partial), domain: 'org', sentinel }
}

function schema(nullable: boolean): LiveSchema {
  return {
    columns: [
      {
        table: 'child',
        column: 'org_id',
        dataType: 'int',
        columnType: 'int',
        characterMaximumLength: null,
        extra: '',
        nullable,
        columnKey: '',
      },
    ],
    indexes: [],
    foreignKeys: [],
    triggers: [],
  }
}

function conn(fields: Record<string, unknown>): SqlConn & { sql: string[] } {
  const sql: string[] = []
  return {
    sql,
    async query(text: string) {
      sql.push(text)
      for (const [field, value] of Object.entries(fields)) {
        if (text.includes(field)) return [[{ [field]: value }], []]
      }
      return [[], []]
    },
  }
}

const none = new Set<string>()

describe('orphan policy', () => {
  it('deletes by the old id and counts a numeric string', async () => {
    const db = conn({ idmap_count: 4, present_count: 2, orphan_count: '2', row_count: 10 })
    const tallies = await enforceOrphans(
      db,
      schema(true),
      [column({ orphan_policy: 'delete_row' })],
      'prod-clone',
      none,
    )
    expect(tallies).toEqual([{ table: 'child', column: 'org_id', cleared: 0, deleted: 2 }])
    expect(db.sql.some((text) => text.startsWith('DELETE c'))).toBe(true)
  })

  it('clears a nullable column and refuses a required one', async () => {
    const cleared = conn({ idmap_count: 4, present_count: 1, orphan_count: 1, row_count: 10 })
    const tallies = await enforceOrphans(
      cleared,
      schema(true),
      [column({ orphan_policy: 'clear' }, true)],
      'prod-clone',
      none,
    )
    expect(tallies[0]?.cleared).toBe(1)
    expect(cleared.sql.some((text) => text.includes('NOT IN (-1, 0)'))).toBe(true)
    await expect(
      enforceOrphans(
        conn({ idmap_count: 4, present_count: 1, orphan_count: 1, row_count: 10 }),
        schema(false),
        [column({ orphan_policy: 'clear' })],
        'prod-clone',
        none,
      ),
    ).rejects.toThrow(/clear on required column child.org_id/)
  })

  it('treats a non-numeric count as zero and aborts over the limit', async () => {
    const quiet = await enforceOrphans(
      conn({ idmap_count: 'nope', present_count: 0, orphan_count: 0, row_count: 1 }),
      schema(true),
      [column({ orphan_policy: 'clear' })],
      'local',
      none,
    )
    expect(quiet).toEqual([])
    await expect(
      enforceOrphans(
        conn({ idmap_count: 1, present_count: 1, orphan_count: 3, row_count: 4 }),
        schema(true),
        [column({ orphan_policy: 'clear', orphan_limit: 2 })],
        'prod-clone',
        none,
      ),
    ).rejects.toThrow(/orphan foreign key child.org_id count=3/)
    await expect(
      enforceOrphans(
        conn({ idmap_count: 1, present_count: 1, orphan_count: 1, row_count: 4 }),
        schema(true),
        [column({ orphan_policy: 'clear', sources: ['prod-clone'] })],
        'local',
        none,
      ),
    ).rejects.toThrow(/orphan foreign key child.org_id count=1/)
  })
})
