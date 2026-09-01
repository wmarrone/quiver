import {
  LOCATIONS_CSV_HEADERS,
  locationsCsvFilename,
  locationsToCsv,
} from '@/components/operational/locationsCsv'
import type { LocationResponse } from '@quiver/types'
import { describe, expect, it } from 'vitest'

function loc(partial: Partial<LocationResponse> = {}): LocationResponse {
  return {
    id: 1,
    slug: 'hub-main',
    orgId: 10,
    ownerOrgSlug: 'hub',
    ownerName: 'Hub',
    ownerEhrSystem: null,
    ownerEhrPracticeId: null,
    name: 'Hub Main',
    type: 'physical',
    addressLine1: '1 Main',
    addressLine2: null,
    city: 'Austin',
    state: 'TX',
    postalCode: '78701',
    country: 'US',
    phone: '+15125551212',
    phoneExt: '10',
    phoneType: 'work',
    email: 'front@hub.example',
    clinicType: 'primary',
    fax: '5125559999',
    website: 'https://hub.example',
    taxId: '12-3456789',
    squareFootage: 2400,
    treatmentRoomCount: 4,
    internalCode: 'H1',
    timeZone: null,
    tenure: 'leased',
    hasMortgage: null,
    occupiedSince: null,
    operatingSchedule: null,
    operationalStatus: 'active',
    acquiredDate: null,
    hours: [],
    openedOn: null,
    operatingUnitSlug: null,
    tagSlugs: [],
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...partial,
  }
}

function csvBody(csv: string): string {
  expect(csv.startsWith('\uFEFF')).toBe(true)
  return csv.slice(1)
}

function parseRow(line: string): string[] {
  const cells: string[] = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        cur += ch
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
      continue
    }
    if (ch === ',') {
      cells.push(cur)
      cur = ''
      continue
    }
    cur += ch
  }
  cells.push(cur)
  return cells
}

describe('locationsToCsv', () => {
  it('emits BOM, catalog names, contact fields, and a tab-prefixed zip', () => {
    const csv = locationsToCsv([loc({ postalCode: '02115' })])
    const body = csvBody(csv)
    const [headerLine, dataLine] = body.trimEnd().split('\n')
    expect(headerLine).toBe(LOCATIONS_CSV_HEADERS.join(','))
    const cells = parseRow(dataLine!)
    expect(cells).toHaveLength(LOCATIONS_CSV_HEADERS.length)
    expect(cells[0]).toBe('Hub')
    expect(cells[1]).toBe('Hub Main')
    expect(cells[2]).toBe('H1')
    expect(cells[3]).toBe('1 Main')
    expect(cells[5]).toBe('Austin')
    expect(cells[6]).toBe('TX')
    expect(cells[7]).toBe('\t02115')
    expect(cells[8]).toBe('US')
    expect(cells[9]).toBe('+15125551212')
    expect(cells[10]).toBe('10')
    expect(cells[11]).toBe('Work')
    expect(cells[12]).toBe('front@hub.example')
    expect(cells[13]).toBe('5125559999')
    expect(cells[14]).toBe('https://hub.example')
    expect(cells[15]).toBe('Primary Clinic')
    expect(cells[16]).toBe('Active')
    expect(cells[17]).toBe('Physical')
    expect(csv).not.toContain('12-3456789')
    expect(csv).not.toContain(',work,')
    expect(csv).not.toContain(',primary,')
  })

  it('quotes commas in names and leaves null contact fields empty', () => {
    const csv = locationsToCsv([
      loc({
        ownerName: 'Hub, Inc',
        name: 'North, Suite A',
        postalCode: null,
        phone: null,
        phoneExt: null,
        phoneType: null,
        email: null,
        fax: null,
        website: null,
        clinicType: null,
        operationalStatus: null,
        type: 'virtual',
      }),
    ])
    const body = csvBody(csv)
    const dataLine = body.trimEnd().split('\n')[1]!
    const cells = parseRow(dataLine)
    expect(cells[0]).toBe('Hub, Inc')
    expect(cells[1]).toBe('North, Suite A')
    expect(cells[7]).toBe('')
    expect(cells[9]).toBe('')
    expect(cells[11]).toBe('')
    expect(cells[12]).toBe('')
    expect(cells[13]).toBe('')
    expect(cells[17]).toBe('Virtual')
    expect(dataLine).toContain('"Hub, Inc"')
  })
})

describe('locationsCsvFilename', () => {
  it('uses the local calendar date', () => {
    expect(locationsCsvFilename(new Date(2026, 8, 1))).toBe('locations-2026-09-01.csv')
  })
})
