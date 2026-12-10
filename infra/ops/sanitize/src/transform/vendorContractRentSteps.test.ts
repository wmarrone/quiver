import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadMap } from '../map/loadMap.js'
import { safeTablePhiFindings } from '../schema-coverage/safeTablePhi.js'
import type { LiveColumn, LiveSchema } from '../schema-coverage/liveSchema.js'
import { scrubBatch } from './scrubFake.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const mapPath = path.resolve(here, '../../classification-map.yaml')

describe('vendor contract rent step sanitization (QVR-200)', () => {
  it('classifies the table safe, remaps keys, scrubs the note, and never SETs the generated date', () => {
    const { map } = loadMap(mapPath)
    const table = map.entries.find(
      (entry) => entry.table === 'vendor_contract_rent_steps' && entry.column === undefined,
    )
    expect(table?.class).toBe('safe')
    for (const column of ['id', 'vendor_contract_id', 'org_id']) {
      const entry = map.entries.find(
        (row) => row.table === 'vendor_contract_rent_steps' && row.column === column,
      )
      expect(entry?.action).toBe('structural_remap')
      expect(entry?.remap_format).toBe('surrogate_int')
    }
    const slug = map.entries.find(
      (row) => row.table === 'vendor_contract_rent_steps' && row.column === 'slug',
    )
    expect(slug?.remap_format).toBe('slug')
    const note = map.entries.find(
      (row) => row.table === 'vendor_contract_rent_steps' && row.column === 'note',
    )
    expect(note?.action).toBe('scrub_fake')
    expect(note?.fake_format).toBe('free_text')
    expect(
      map.entries.some(
        (row) =>
          row.table === 'vendor_contract_rent_steps' && row.column === 'active_effective_date',
      ),
    ).toBe(false)
    expect(table?.notes).toMatch(/never SET/i)
  })

  it('scrubs a rent step note to a redacted stand-in', () => {
    const out = scrubBatch({
      pepper: 'qvr-200-test-pepper',
      table: 'vendor_contract_rent_steps',
      column: 'note',
      format: 'free_text',
      maxLength: 10000,
      unique: false,
      rows: [{ id: '1', value: 'Increase after the build-out' }],
    }).get('1')
    expect(out).toMatch(/^\[redacted [0-9a-f]{8}\]$/)
    expect(out).not.toContain('build-out')
  })

  it('QVR-200-AC11 scrubs the note and a stripped map returns a finding', () => {
    const columns = [
      'id',
      'slug',
      'org_id',
      'vendor_contract_id',
      'effective_date',
      'amount_cents',
      'note',
      'active_effective_date',
      'created_at',
      'updated_at',
      'deactivated_at',
    ]
    const live: LiveSchema = {
      columns: columns.map(
        (column): LiveColumn => ({
          table: 'vendor_contract_rent_steps',
          column,
          dataType: 'varchar',
          columnType: 'varchar(32)',
          characterMaximumLength: 32,
          extra: '',
          nullable: true,
          columnKey: '',
        }),
      ),
      indexes: [],
      foreignKeys: [],
      triggers: [],
    }
    const { map } = loadMap(mapPath)
    expect(safeTablePhiFindings(live, map.entries)).toEqual([])
    const scrubbed = scrubBatch({
      pepper: 'qvr-200-test-pepper',
      table: 'vendor_contract_rent_steps',
      column: 'note',
      format: 'free_text',
      maxLength: 10000,
      unique: false,
      rows: [{ id: '1', value: 'tenant note should not survive' }],
    }).get('1')
    expect(scrubbed).toMatch(/^\[redacted [0-9a-f]{8}\]$/)
    expect(scrubbed).not.toContain('tenant note should not survive')
    const withoutOrg = map.entries.filter(
      (entry) => !(entry.table === 'vendor_contract_rent_steps' && entry.column === 'org_id'),
    )
    expect(safeTablePhiFindings(live, withoutOrg)).toContain(
      'safe key column vendor_contract_rent_steps.org_id is not in key_remap',
    )
    const withoutNote = map.entries.filter(
      (entry) => !(entry.table === 'vendor_contract_rent_steps' && entry.column === 'note'),
    )
    expect(safeTablePhiFindings(live, withoutNote)).toContain(
      'possible PHI column vendor_contract_rent_steps.note in safe table; fix the design or reclassify',
    )
  })
})
