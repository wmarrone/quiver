import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadMap } from '../map/loadMap.js'
import { hostDomain } from '../remap/polymorphic.js'
import { scrubBatch } from './scrubFake.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const mapPath = path.resolve(here, '../../classification-map.yaml')

describe('staff licensure & profile sanitization (QVR-152-SAN-02)', () => {
  const pepper = 'qvr-152-test-pepper'

  it('maps staff_profile and staff_license columns cleanly and never SETs active_slot', () => {
    const { map } = loadMap(mapPath)

    const profileTable = map.entries.find(
      (e) => e.table === 'staff_profile' && e.column === undefined,
    )
    expect(profileTable?.class).toBe('phi')
    const npiCol = map.entries.find((c) => c.table === 'staff_profile' && c.column === 'npi_number')
    expect(npiCol?.action).toBe('scrub_fake')
    expect(npiCol?.fake_format).toBe('opaque')

    const licenseTable = map.entries.find(
      (e) => e.table === 'staff_license' && e.column === undefined,
    )
    expect(licenseTable?.class).toBe('phi')
    const numCol = map.entries.find(
      (c) => c.table === 'staff_license' && c.column === 'license_number',
    )
    expect(numCol?.action).toBe('scrub_fake')
    expect(numCol?.fake_format).toBe('opaque')

    const notesCol = map.entries.find((c) => c.table === 'staff_license' && c.column === 'notes')
    expect(notesCol?.action).toBe('scrub_fake')
    expect(notesCol?.fake_format).toBe('free_text')

    const activeSlotCol = map.entries.find(
      (c) => c.table === 'staff_license' && c.column === 'active_slot',
    )
    expect(activeSlotCol?.action).toBe('keep')
    expect(activeSlotCol?.notes).toMatch(/Never SET/i)
  })

  it('scrubs npi_number within varchar(10), license_number, and notes to distinct fake values', () => {
    const npiOut = scrubBatch({
      pepper,
      table: 'staff_profile',
      column: 'npi_number',
      format: 'opaque',
      maxLength: 10,
      unique: false,
      rows: [{ id: '1', value: '1234567893' }],
    }).get('1')
    expect(npiOut).toBeDefined()
    expect(npiOut).not.toBe('1234567893')
    expect(npiOut!.length).toBeLessThanOrEqual(10)

    const licenseNumOut = scrubBatch({
      pepper,
      table: 'staff_license',
      column: 'license_number',
      format: 'opaque',
      maxLength: 100,
      unique: false,
      rows: [{ id: '2', value: 'TX-AUD-998877' }],
    }).get('2')
    expect(licenseNumOut).toBeDefined()
    expect(licenseNumOut).not.toBe('TX-AUD-998877')

    const notesOut = scrubBatch({
      pepper,
      table: 'staff_license',
      column: 'notes',
      format: 'free_text',
      maxLength: 10000,
      unique: false,
      rows: [{ id: '3', value: 'Board renewal pending verification' }],
    }).get('3')
    expect(notesOut).toBeDefined()
    expect(notesOut).not.toContain('Board renewal')
    expect(notesOut).toMatch(/^\[redacted [0-9a-f]{8}\]$/)
  })

  it('remaps document.host_id for host_type = 6 (staff) to the user domain', () => {
    expect(hostDomain('document_host', 6)).toBe('user')
  })
})
