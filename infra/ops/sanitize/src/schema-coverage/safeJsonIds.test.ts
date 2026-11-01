import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import type { LiveSchema } from './liveSchema.js'
import type { StreamConn } from './jsonPathWalk.js'
import { assertSafeJsonIds } from './safeJsonIds.js'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'operational_metadata', identifies: 'none', notes: 'fixture', ...partial }
}

const schema: LiveSchema = {
  columns: [
    {
      table: 'vcp_plan_revision',
      column: 'working_snapshot',
      dataType: 'json',
      columnType: 'json',
      characterMaximumLength: null,
      extra: '',
      nullable: true,
      columnKey: '',
    },
    {
      table: 'marketing_support_list',
      column: 'webhook_headers_json',
      dataType: 'json',
      columnType: 'json',
      characterMaximumLength: null,
      extra: '',
      nullable: true,
      columnKey: '',
    },
  ],
  indexes: [],
  foreignKeys: [],
  triggers: [],
}

const entries: MapEntry[] = [
  entry({ table: 'vcp_plan_revision', class: 'safe', action: 'keep' }),
  entry({ table: 'marketing_support_list', class: 'safe', action: 'keep' }),
  entry({
    table: 'marketing_support_list',
    column: 'webhook_headers_json',
    action: 'secrets_null',
    semantic_role: 'secret',
  }),
  entry({
    table: 'vcp_plan_revision',
    path: 'working_snapshot.units[].targetOrgId',
    action: 'structural_remap',
    remap_format: 'surrogate_int',
    remap_domain: 'org',
  }),
]

function stream(docs: Record<string, unknown>): StreamConn {
  return {
    async *streamQuery(sql: string) {
      const column = sql.includes('webhook_headers_json')
        ? 'webhook_headers_json'
        : 'working_snapshot'
      const doc = docs[column]
      if (doc !== undefined) yield { doc: JSON.stringify(doc) }
    },
  }
}

describe('safe json id keys', () => {
  it('aborts when a snapshot carries an id-shaped key that the map does not name', async () => {
    const conn = stream({
      working_snapshot: { units: [{ targetOrgId: 1, extraOrgId: 9 }] },
      webhook_headers_json: { clientId: 'secret' },
    })
    await expect(assertSafeJsonIds(conn, schema, entries)).rejects.toThrow(
      /unmapped json path vcp_plan_revision\.working_snapshot\.units\[\]\.extraOrgId/,
    )
  })

  it('accepts a covered id and does not read a secrets column', async () => {
    const conn = stream({
      working_snapshot: { units: [{ targetOrgId: 1, label: 'north' }] },
      webhook_headers_json: { clientId: 'secret' },
    })
    await expect(assertSafeJsonIds(conn, schema, entries)).resolves.toBeUndefined()
  })
})
