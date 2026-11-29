import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import * as log from '../log.js'
import type { MapEntry } from '../map/mapSchema.js'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { caseWrites, isCount, isTransactionStatement } from '../testSetup/pagedSql.js'
import { recordingConn } from '../testSetup/recordingConn.js'
import { applyJsonWrites } from '../transform/applyJsonWrites.js'

interface Row {
  id: number
  doc: string
}

const AS_OF = new Date('2026-10-28T00:00:00Z')
const PEPPER = 'appendix-test-pepper'
const SECRET = '{"label":"kept","drop":"secret"}'
const CLEAN = '{"label":"kept","drop":null}'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'free_text', identifies: 'none', notes: 'fixture', ...partial }
}

function rowsOf(count: number, text: (id: number) => string): Row[] {
  return Array.from({ length: count }, (_, index) => ({ id: index + 1, doc: text(index + 1) }))
}

/** One table of JSON documents that answers the watermark, COUNT, keyset pages and CASE writes. */
function tableConn(
  rows: Row[],
  hooks: { skipAfter?: number; failOnPage?: number } = {},
): { conn: SqlConn; written: Map<number, string>; updates: string[] } {
  const written = new Map<number, string>()
  const updates: string[] = []
  let updatesSeen = 0
  const conn: SqlConn = {
    async query(sql: string, params?: unknown[]): Promise<[unknown, unknown]> {
      if (sql.includes('_sanitize_clone_watermark')) return [[{ run_id: 'run' }], []]
      if (isTransactionStatement(sql)) return [[], []]
      if (isCount(sql)) return [[{ n: rows.length }], []]
      if (sql.startsWith('SELECT')) {
        const after = Number(params?.[0] ?? 0)
        const limit = Number(/LIMIT (\d+)/.exec(sql)?.[1] ?? 5000)
        const page = rows.filter((row) => row.id > after).slice(0, limit)
        const skipped = hooks.skipAfter !== undefined && after >= hooks.skipAfter
        return [skipped ? [] : page.map((row) => ({ id: String(row.id), doc: row.doc })), []]
      }
      updatesSeen += 1
      if (hooks.failOnPage !== undefined && updatesSeen === hooks.failOnPage) {
        throw new Error('write failed')
      }
      updates.push(sql)
      for (const write of caseWrites(sql, params) ?? []) {
        written.set(Number(write.id), String(write.value))
      }
      return [[], []]
    },
  }
  return { conn, written, updates }
}

const dropSecret = [entry({ table: 'json_cell', path: 'payload.drop', action: 'secrets_null' })]

async function run(conn: SqlConn, entries: readonly MapEntry[], pageSize: number): Promise<void> {
  await applyJsonWrites(conn, entries, PEPPER, AS_OF, 'run', pageSize)
}

describe('paged writers (QVR-256 slice 3)', () => {
  it('writes at most one statement per 500 ids and one transaction per page', async () => {
    const info = vi.spyOn(log, 'logInfo').mockImplementation(() => undefined)
    const table = tableConn(rowsOf(1200, () => SECRET))
    const recorded = recordingConn(table.conn)
    await run(recorded.conn, dropSecret, 1000)
    const kinds = recorded.events.map((event) => event.kind)
    expect(kinds.filter((kind) => kind === 'start')).toHaveLength(2)
    expect(kinds.filter((kind) => kind === 'commit')).toHaveLength(2)
    expect(kinds).not.toContain('rollback')
    // Pages of 1000 and 200 ids: ceil(1000 / 500) + ceil(200 / 500) statements, not 1200.
    expect(table.updates).toHaveLength(3)
    expect(table.written.size).toBe(1200)
    const progress = info.mock.calls.filter(
      (call) => (call[1] as { event?: string } | undefined)?.event === 'phase.progress',
    )
    expect(progress).toHaveLength(2)
    info.mockRestore()
  })

  it('opens and closes each transaction around its own page', async () => {
    const table = tableConn(rowsOf(5, () => SECRET))
    const recorded = recordingConn(table.conn)
    await run(recorded.conn, dropSecret, 2)
    const boundaries = recorded.events
      .filter((event) => event.kind !== 'query' || event.sql.startsWith('UPDATE'))
      .map((event) => (event.kind === 'query' ? 'write' : event.kind))
    expect(boundaries).toEqual([
      'start',
      'write',
      'commit',
      'start',
      'write',
      'commit',
      'start',
      'write',
      'commit',
    ])
  })

  it('does not write a document the rules leave unchanged', async () => {
    const table = tableConn(rowsOf(6, (id) => (id % 2 === 0 ? SECRET : CLEAN)))
    await run(table.conn, dropSecret, 1000)
    expect([...table.written.keys()].sort((left, right) => left - right)).toEqual([2, 4, 6])
  })

  it('rewrites a column with several paths once per row', async () => {
    const rows = rowsOf(3, () => '{"label":"kept","drop":"secret","also":"secret"}')
    const table = tableConn(rows)
    await run(
      table.conn,
      [
        entry({ table: 'json_cell', path: 'payload.drop', action: 'secrets_null' }),
        entry({ table: 'json_cell', path: 'payload.also', action: 'secrets_null' }),
      ],
      1000,
    )
    expect(table.updates).toHaveLength(1)
    expect(JSON.parse(table.written.get(1) ?? 'null')).toEqual({
      label: 'kept',
      drop: null,
      also: null,
    })
  })

  it('rolls back the failing page and fails the run, keeping the pages already committed', async () => {
    const table = tableConn(
      rowsOf(4, () => SECRET),
      { failOnPage: 2 },
    )
    const recorded = recordingConn(table.conn)
    await expect(run(recorded.conn, dropSecret, 2)).rejects.toThrow(/write failed/)
    const kinds = recorded.events.map((event) => event.kind)
    expect(kinds.filter((kind) => kind === 'commit')).toHaveLength(1)
    expect(kinds.filter((kind) => kind === 'rollback')).toHaveLength(1)
    expect([...table.written.keys()].sort((left, right) => left - right)).toEqual([1, 2])
  })

  it('fails the run when a page is skipped', async () => {
    const table = tableConn(
      rowsOf(6, () => SECRET),
      { skipAfter: 2 },
    )
    await expect(run(table.conn, dropSecret, 2)).rejects.toThrow(/page count mismatch json_cell/)
  })
})

const WRITERS = [
  'transform/applyJsonWrites.ts',
  'schema-coverage/dropUnmapped.ts',
  'remap/jsonPathRemap.ts',
  'remap/composites.ts',
  'remap/polymorphic.ts',
  'remap/polymorphicResource.ts',
  'remap/polymorphicShared.ts',
  'remap/polymorphicSql.ts',
  'remap/compositesSql.ts',
  'transform/generalizeSql.ts',
  'transform/rareValues.ts',
  'sql/valueMap.ts',
  'remap/slugRemap.ts',
  'transform/columnGuards.ts',
  'transform/columnPages.ts',
]

describe('paged writers issue no per-row statement (QVR-256 P1)', () => {
  it.each(WRITERS)('%s has no query inside a loop over rows', (name) => {
    const source = readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), 'utf8')
    const perRow =
      /for \(const (?:row|write|id|user) of [^)]*\) \{\s*(?:\/\/[^\n]*\s*)*await (?:conn\.)?query\(/
    expect(perRow.test(source)).toBe(false)
  })
})
