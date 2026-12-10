import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadMap } from '../map/loadMap.js'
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
})
