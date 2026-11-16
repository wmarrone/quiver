import { describe, expect, it } from 'vitest'
import type { AuditResourceRule, MapEntry } from '../map/mapSchema.js'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import type { OrphanTally } from './orphanPolicy.js'
import { applyPolymorphic } from './polymorphic.js'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'operational_metadata', identifies: 'none', notes: 'fixture', ...partial }
}

const audit = entry({
  table: 'audit_log',
  column: 'resource_id',
  action: 'structural_remap',
  remap_format: 'resource_id',
  orphan_policy: 'clear',
})

const pepper = 'appendix-test-pepper'

interface Pair {
  old_id: string
  new_id: string
}

function lookup(
  type: string,
  table: string,
  extra: Partial<AuditResourceRule> = {},
): AuditResourceRule {
  return { action: 'lookup', notes: type, resource_type: type, lookup: table, ...extra }
}

function resourceConn(
  rows: Array<Record<string, unknown>>,
  maps: Record<string, Pair[]>,
  updates: Array<{ sql: string; params?: unknown[] }>,
  rowCount = rows.length,
): SqlConn {
  return {
    async query(sql: string, params?: unknown[]) {
      if (sql.startsWith('SELECT `run_id`')) return [[{ run_id: 'run' }], []]
      if (sql.includes('resource_type')) return [rows, []]
      if (sql.includes('old_id')) return [maps[String(params?.[0] ?? '')] ?? [], []]
      if (sql.startsWith('UPDATE')) {
        updates.push({ sql, params })
        return [[], []]
      }
      if (sql.includes('row_count')) return [[{ row_count: rowCount }], []]
      return [[], []]
    },
  }
}

async function logged(run: () => Promise<unknown>): Promise<string> {
  const original = process.stdout.write
  let text = ''
  process.stdout.write = ((chunk: string | Uint8Array) => {
    text += String(chunk)
    return true
  }) as typeof process.stdout.write
  try {
    await run()
  } finally {
    process.stdout.write = original
  }
  return text
}

async function runRows(
  rows: Array<Record<string, unknown>>,
  maps: Record<string, Pair[]>,
  rules: readonly AuditResourceRule[],
  source: 'local' | 'prod-clone' = 'local',
  extra: MapEntry[] = [],
): Promise<{
  updates: Array<{ sql: string; params?: unknown[] }>
  tallies: OrphanTally[]
  log: string
}> {
  const updates: Array<{ sql: string; params?: unknown[] }> = []
  const conn = resourceConn(rows, maps, updates)
  let tallies: OrphanTally[] = []
  const log = await logged(async () => {
    tallies = await applyPolymorphic(
      conn,
      [...extra, audit],
      pepper,
      'run',
      source,
      undefined,
      rules,
    )
  })
  return { updates, tallies, log }
}

describe('audit resource lookups', () => {
  it('keeps a logged zero and still nulls zero on a deleted table', async () => {
    const rows = [
      { id: 1, action: 'cdr_patient.list', resource_type: 'cdr_patient', resource_id: 0 },
      { id: 2, action: 'cdr_patient.read', resource_type: 'cdr_patient', resource_id: 5 },
      { id: 3, action: 'assistant.grant', resource_type: 'assistant_oauth_grant', resource_id: 0 },
    ]
    const rules = [{ action: 'keep' as const, notes: 'zero', when_value: 'zero' as const }]
    const extra = [
      entry({ table: 'assistant_oauth_grant', action: 'delete_rows', class: 'delete_rows' }),
    ]
    for (const source of ['local', 'prod-clone'] as const) {
      const found = await runRows(
        rows,
        { cdr_patient: [{ old_id: '5', new_id: '50' }] },
        rules,
        source,
        extra,
      )
      expect(found.updates).toEqual([
        { sql: 'UPDATE `audit_log` SET `resource_id` = ? WHERE `id` = ?', params: ['50', '2'] },
        { sql: 'UPDATE `audit_log` SET `resource_id` = NULL WHERE `id` = ?', params: ['3'] },
      ])
      expect(found.tallies).toEqual([
        { table: 'audit_log', column: 'resource_id', cleared: 1, deleted: 0 },
      ])
      expect(found.log).toContain('orphan foreign key audit_log.resource_id {"count":1}')
    }
  })

  it('rewrites a straight lookup through the named table', async () => {
    const straight = [
      ['authorization', 'user', '51'],
      ['financial_dashboard_worklist', 'org', '52'],
      ['financial_dashboard_ledger', 'org', '52'],
      ['financial_dashboard_opportunity_visits', 'org', '52'],
      ['cdr_scheduled_harvest', 'org', '52'],
      ['marketing_support_list_download', 'marketing_support_list_download_grant', '53'],
    ] as const
    const rows = straight.map(([type], index) => ({
      id: index + 1,
      resource_type: type,
      resource_id: 5,
      ...(index === 0 ? {} : { action: `${type}.read` }),
    }))
    const maps: Record<string, Pair[]> = {
      user: [{ old_id: '5', new_id: '51' }],
      org: [{ old_id: '5', new_id: '52' }],
      marketing_support_list_download_grant: [{ old_id: '5', new_id: '53' }],
    }
    for (const [type] of straight) maps[type] = [{ old_id: '5', new_id: '99' }]
    const found = await runRows(
      rows,
      maps,
      straight.map(([type, table]) => lookup(type, table)),
    )
    expect(found.updates.map((update) => update.params)).toEqual(
      straight.map(([, , next], index) => [next, String(index + 1)]),
    )
  })

  it('uses the patient map for a device id that also matches a device', async () => {
    const found = await runRows(
      [
        {
          id: 1,
          action: 'cdr_patient_device.list',
          resource_type: 'cdr_patient_device',
          resource_id: 5,
        },
        {
          id: 2,
          action: 'cdr_patient_device.list',
          resource_type: 'cdr_patient_device',
          resource_id: 6,
        },
      ],
      {
        cdr_patient: [{ old_id: '5', new_id: '50' }],
        cdr_patient_device: [
          { old_id: '5', new_id: '90' },
          { old_id: '6', new_id: '91' },
        ],
      },
      [lookup('cdr_patient_device', 'cdr_patient')],
    )
    expect(found.updates).toEqual([
      { sql: 'UPDATE `audit_log` SET `resource_id` = ? WHERE `id` = ?', params: ['50', '1'] },
      { sql: 'UPDATE `audit_log` SET `resource_id` = NULL WHERE `id` = ?', params: ['2'] },
    ])
    expect(found.tallies).toEqual([
      { table: 'audit_log', column: 'resource_id', cleared: 1, deleted: 0 },
    ])
  })

  it('sends a visit list through the patient and a visit create through the visit', async () => {
    const rows = [
      { id: 1, action: 'cdr_visit.list', resource_type: 'cdr_visit', resource_id: 5 },
      { id: 2, action: 'cdr_visit.create', resource_type: 'cdr_visit', resource_id: 5 },
    ]
    const maps = {
      cdr_patient: [{ old_id: '5', new_id: '50' }],
      cdr_visit: [{ old_id: '5', new_id: '70' }],
      org: [{ old_id: '5', new_id: '8' }],
    }
    const found = await runRows(rows, maps, [
      lookup('cdr_visit', 'cdr_patient', { when_action: 'cdr_visit.list' }),
    ])
    expect(found.updates.map((update) => update.params)).toEqual([
      ['50', '1'],
      ['70', '2'],
    ])
    const preferred = await runRows(rows, maps, [
      lookup('cdr_visit', 'org'),
      lookup('cdr_visit', 'cdr_patient', { when_action: 'cdr_visit.list' }),
    ])
    expect(preferred.updates.map((update) => update.params)).toEqual([
      ['50', '1'],
      ['8', '2'],
    ])
  })

  it('uses the item map on a hit and the org map on a miss', async () => {
    const found = await runRows(
      [
        {
          id: 1,
          action: 'scheduled_work.run',
          resource_type: 'scheduled_work_item',
          resource_id: 5,
        },
        {
          id: 2,
          action: 'scheduled_work.enqueue',
          resource_type: 'scheduled_work_item',
          resource_id: 6,
        },
      ],
      {
        scheduled_work_item: [{ old_id: '5', new_id: '15' }],
        org: [
          { old_id: '5', new_id: '8' },
          { old_id: '6', new_id: '16' },
        ],
      },
      [lookup('scheduled_work_item', 'scheduled_work_item', { else_lookup: 'org' })],
    )
    expect(found.updates.map((update) => update.params)).toEqual([
      ['15', '1'],
      ['16', '2'],
    ])
  })

  it('prefers the connection map over the org map', async () => {
    const found = await runRows(
      [
        {
          id: 1,
          action: 'noah_es.connection.view',
          resource_type: 'noah_es_connection',
          resource_id: 5,
        },
        {
          id: 2,
          action: 'noah_es.connection.view',
          resource_type: 'noah_es_connection',
          resource_id: 7,
        },
      ],
      {
        noah_es_connection: [{ old_id: '5', new_id: '25' }],
        org: [
          { old_id: '5', new_id: '8' },
          { old_id: '7', new_id: '17' },
        ],
      },
      [lookup('noah_es_connection', 'noah_es_connection', { else_lookup: 'org' })],
    )
    expect(found.updates.map((update) => update.params)).toEqual([
      ['25', '1'],
      ['17', '2'],
    ])
  })

  it('clears a missing connection or measure on both sources', async () => {
    const rows = [
      {
        id: 1,
        action: 'org_ehr_connection.update',
        resource_type: 'org_ehr_connection',
        resource_id: 5,
      },
      {
        id: 2,
        action: 'cdr_patient_measure.read',
        resource_type: 'cdr_patient_measure',
        resource_id: 6,
      },
    ]
    const maps = {
      org_ehr_connection: [{ old_id: '9', new_id: '90' }],
      org: [
        { old_id: '5', new_id: '15' },
        { old_id: '6', new_id: '16' },
      ],
      cdr_patient_measure: [{ old_id: '9', new_id: '91' }],
      cdr_patient_device: [{ old_id: '6', new_id: '77' }],
    }
    for (const source of ['local', 'prod-clone'] as const) {
      const found = await runRows(rows, maps, [], source)
      expect(found.updates).toEqual([
        { sql: 'UPDATE `audit_log` SET `resource_id` = NULL WHERE `id` = ?', params: ['1'] },
        { sql: 'UPDATE `audit_log` SET `resource_id` = NULL WHERE `id` = ?', params: ['2'] },
      ])
      expect(found.tallies).toEqual([
        { table: 'audit_log', column: 'resource_id', cleared: 2, deleted: 0 },
      ])
      expect(found.log).toContain('orphan foreign key audit_log.resource_id {"count":2}')
    }
  })

  it('stops when missing resource ids pass the ceiling', async () => {
    const rows = Array.from({ length: 1001 }, (_, index) => ({
      id: index + 1,
      action: 'org_ehr_connection.update',
      resource_type: 'org_ehr_connection',
      resource_id: index + 1,
    }))
    const updates: Array<{ sql: string; params?: unknown[] }> = []
    const conn = resourceConn(
      rows,
      { org_ehr_connection: [{ old_id: '99999', new_id: '1' }] },
      updates,
    )
    await expect(
      logged(() => applyPolymorphic(conn, [audit], pepper, 'run', 'prod-clone')),
    ).rejects.toThrow(/orphan foreign key audit_log.resource_id count=1001/)
    expect(updates).toEqual([])
  })
})
