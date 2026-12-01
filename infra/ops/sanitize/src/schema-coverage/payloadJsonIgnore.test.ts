import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { assertDetermined, loadMap, loadMapBytes } from '../map/loadMap.js'
import { jsonPathWalk, type StreamConn } from './jsonPathWalk.js'

const mapPath = fileURLToPath(new URL('../../classification-map.yaml', import.meta.url))
const determinationPath = fileURLToPath(new URL('../../expert-determination.yaml', import.meta.url))
const mapText = readFileSync(mapPath, 'utf8')

const PAYLOAD_COLUMN = '  - table: scheduled_work_item\n    column: payload_json\n'
const NEXT_COLUMN = '  - table: scheduled_work_item\n    column: requested_by_user_id\n'
const IGNORE_LINE = '    json_walk: ignore\n'
const SCOPE_CHILD = `  - table: scheduled_work_item
    path: payload_json.scope
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: "Visit-date recompute scope. packages/types scheduledWork.ts. D17."
`

/** The payload_json column block, from its entry up to the next scheduled_work_item column. */
function payloadBlock(text: string): string {
  const start = text.indexOf(PAYLOAD_COLUMN)
  const end = text.indexOf(NEXT_COLUMN)
  expect(start).toBeGreaterThan(-1)
  expect(end).toBeGreaterThan(start)
  return text.slice(start, end)
}

function replaceBlock(text: string, block: string): string {
  return text.replace(payloadBlock(text), block)
}

function conn(docs: Record<string, unknown[]>): StreamConn & { sql: string[] } {
  const sql: string[] = []
  return {
    sql,
    streamQuery(text: string) {
      sql.push(text)
      const found = Object.entries(docs).find(([key]) => {
        const [table, column] = key.split('.')
        return text.includes(`\`${table}\``) && text.includes(`\`${column}\``)
      })
      return (async function* () {
        for (const doc of found?.[1] ?? []) yield { doc: JSON.stringify(doc) }
      })()
    },
  }
}

describe('scheduled_work_item.payload_json is ignored as a whole column (QVR-216)', () => {
  it('QVR-216-AC1: the map is version 20 and the column carries the ignore with no path children', () => {
    const loaded = loadMap(mapPath)
    expect(loaded.map.map_version).toBe(20)
    const column = loaded.map.entries.find(
      (item) => item.table === 'scheduled_work_item' && item.column === 'payload_json',
    )
    expect(column?.action).toBe('keep')
    expect(column?.json_walk).toBe('ignore')
    const children = loaded.map.entries.filter(
      (item) =>
        item.table === 'scheduled_work_item' &&
        (item.path === 'payload_json' ||
          item.path?.startsWith('payload_json.') === true ||
          item.path?.startsWith('payload_json[') === true),
    )
    expect(children).toEqual([])
    // The current bytes are the unsigned version 20 draft (QVR-268 visit workspace and QVR-247
    // visit-window tables on
    // top of version 19). Mark signs it; until then a prod-clone pack is refused. The
    // signed version 14 and 15 rows bind to earlier map bytes.
    expect(() => assertDetermined(loaded.mapSha256, 20, determinationPath, 'prod-clone')).toThrow(
      /not signed/,
    )
  })

  it('QVR-216-pass-through: the walk never reads payload_json, so unknown keys are copied as stored', async () => {
    const loaded = loadMap(mapPath)
    const document = {
      lockHolder: 'x',
      from: '2026-01',
      to: '2026-02',
      actorUserId: 'a',
      actorOrgId: 'b',
      effectiveOrgId: 'c',
      actingAsUserId: 'd',
      oldVersion: 1,
      newVersion: 2,
      environment: 'test',
      commitSha: 'e',
      runSlug: 'f',
      sentinel: 'QV216SENTINEL',
    }
    const before = structuredClone(document)
    const reads: string[] = []
    const streaming = conn({ 'scheduled_work_item.payload_json': [document] })
    const guarded: StreamConn = {
      streamQuery(text: string) {
        reads.push(text)
        if (text.includes('`scheduled_work_item`') && text.includes('`payload_json`')) {
          throw new Error('the walk read payload_json')
        }
        return streaming.streamQuery(text)
      },
    }
    await expect(jsonPathWalk(guarded, loaded.map.entries)).resolves.toBeDefined()
    expect(reads.length).toBeGreaterThan(0)
    expect(document).toEqual(before)
  })

  it('QVR-216-pass-through-no-writer: no other map entry targets the column', () => {
    const loaded = loadMap(mapPath)
    const targets = loaded.map.entries.filter(
      (item) =>
        item.table === 'scheduled_work_item' &&
        (item.column === 'payload_json' || item.path?.startsWith('payload_json') === true),
    )
    expect(targets).toHaveLength(1)
    const [only] = targets
    expect(only?.action).toBe('keep')
    for (const key of [
      'generalize',
      'guard',
      'rewrite',
      'fake_format',
      'remap_format',
      'remap_domain',
      'shape',
      'unmapped',
    ] as const) {
      expect(only?.[key], key).toBeUndefined()
    }
  })

  it('QVR-216-AC2a: restoring a path child and removing the setting re-enables the walk, which fails closed', async () => {
    const block = payloadBlock(mapText)
    expect(block).toContain(IGNORE_LINE)
    const mutated = replaceBlock(mapText, block.replace(IGNORE_LINE, '') + SCOPE_CHILD)
    const loaded = loadMapBytes(Buffer.from(mutated))
    const walking = conn({
      'scheduled_work_item.payload_json': [
        { scope: 'org', to: '2026-01', sentinel: 'QV216SENTINEL' },
      ],
    })
    const error = await jsonPathWalk(walking, loaded.map.entries).then(
      () => undefined,
      (caught: unknown) => caught as Error,
    )
    expect(error?.message).toMatch(/^unmapped json path scheduled_work_item\.payload_json\.to$/)
    expect(error?.message).not.toContain('QV216SENTINEL')
  })

  it('QVR-216-AC2a-control: deleting only the setting leaves the column unwalked', async () => {
    const block = payloadBlock(mapText)
    const mutated = replaceBlock(mapText, block.replace(IGNORE_LINE, ''))
    const loaded = loadMapBytes(Buffer.from(mutated))
    const walking = conn({
      'scheduled_work_item.payload_json': [{ to: '2026-01', sentinel: 'QV216SENTINEL' }],
    })
    await jsonPathWalk(walking, loaded.map.entries)
    expect(walking.sql.some((text) => text.includes('`payload_json`'))).toBe(false)
  })

  it('QVR-216-AC2b: the setting on a column the allowlist does not name is rejected', () => {
    const anchor =
      '  - table: scheduled_work_item\n    column: result_counts\n    action: keep\n    semantic_role: operational_metadata\n    identifies: none\n'
    expect(mapText).toContain(anchor)
    const mutated = mapText.replace(anchor, `${anchor}${IGNORE_LINE}`)
    expect(() => loadMapBytes(Buffer.from(mutated))).toThrow(
      'json_walk ignore is not named for scheduled_work_item.result_counts',
    )
  })

  it('QVR-216-AC2-action: the setting on a column that is not keep is rejected', () => {
    const anchor =
      '  - table: scheduled_work_item\n    column: requested_by_user_id\n    action: structural_remap\n'
    expect(mapText).toContain(anchor)
    const mutated = mapText.replace(anchor, `${anchor}${IGNORE_LINE}`)
    expect(() => loadMapBytes(Buffer.from(mutated))).toThrow(
      /json_walk is only allowed on a keep column/,
    )
  })

  it('QVR-216-AC2-path: the setting on a path entry or a table entry is rejected', () => {
    const onPath = mapText.replace(NEXT_COLUMN, `${SCOPE_CHILD}${IGNORE_LINE}${NEXT_COLUMN}`)
    expect(() => loadMapBytes(Buffer.from(onPath))).toThrow(
      /json_walk is only allowed on a keep column/,
    )
    const tableEntry = '  - table: scheduled_work_item\n    class: phi\n'
    expect(mapText).toContain(tableEntry)
    const onTable = mapText.replace(tableEntry, `${tableEntry}${IGNORE_LINE}`)
    expect(() => loadMapBytes(Buffer.from(onTable))).toThrow(
      /a table entry cannot carry a column rule/,
    )
  })

  it('QVR-216-AC2-children: a path child under the ignored column is rejected', () => {
    const block = payloadBlock(mapText)
    const mutated = replaceBlock(mapText, block + SCOPE_CHILD)
    expect(() => loadMapBytes(Buffer.from(mutated))).toThrow(
      'scheduled_work_item.payload_json: json_walk ignore cannot have path children',
    )
  })

  it('QVR-216-AC2-unmapped: unmapped on the ignored column is rejected', () => {
    const block = payloadBlock(mapText)
    const mutated = replaceBlock(
      mapText,
      block.replace(IGNORE_LINE, `${IGNORE_LINE}    unmapped: drop\n`),
    )
    expect(() => loadMapBytes(Buffer.from(mutated))).toThrow(
      'scheduled_work_item.payload_json: json_walk ignore cannot set unmapped',
    )
  })
})
