import { createLocationRequestSchema, patchLocationRequestSchema } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import {
  locationCreateBodyLegacyKeys,
  locationPatchBodyLegacyKeys,
  parseBody,
} from '../../util/zodBody'

describe('location request schemas', () => {
  it('createLocationRequestSchema accepts physical', () => {
    const r = parseBody({ name: 'HQ', type: 'physical' }, createLocationRequestSchema, {
      baseLegacyKeys: locationCreateBodyLegacyKeys,
    })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.type).toBe('physical')
      expect(r.value.country).toBe('US')
    }
  })

  it('createLocationRequestSchema rejects invalid type', () => {
    const r = parseBody({ name: 'HQ', type: 'warehouse' }, createLocationRequestSchema, {
      baseLegacyKeys: locationCreateBodyLegacyKeys,
    })
    expect(r.ok).toBe(false)
  })

  it('createLocationRequestSchema rejects orgId', () => {
    const r = parseBody({ name: 'HQ', type: 'virtual', orgId: 9 }, createLocationRequestSchema, {
      baseLegacyKeys: locationCreateBodyLegacyKeys,
    })
    expect(r.ok).toBe(false)
  })

  it('parsePatchLocationBody rejects org_id on patch', () => {
    const r = parseBody({ org_id: 1, name: 'N' }, patchLocationRequestSchema, {
      baseLegacyKeys: locationPatchBodyLegacyKeys,
    })
    expect(r.ok).toBe(false)
  })

  it('accepts openedOn on create and patch', () => {
    const create = parseBody(
      { name: 'HQ', type: 'physical', openedOn: '2024-09-01' },
      createLocationRequestSchema,
      { baseLegacyKeys: locationCreateBodyLegacyKeys },
    )
    expect(create.ok).toBe(true)
    if (create.ok) {
      expect(create.value.openedOn).toBe('2024-09-01')
    }

    const patch = parseBody({ openedOn: null }, patchLocationRequestSchema, {
      baseLegacyKeys: locationPatchBodyLegacyKeys,
    })
    expect(patch.ok).toBe(true)
  })

  it('accepts operational fields and hours on create', () => {
    const r = parseBody(
      {
        name: 'HQ',
        type: 'physical',
        clinicType: 'primary',
        tenure: 'owned',
        hasMortgage: true,
        operatingSchedule: 'full_time',
        operationalStatus: 'active',
        timeZone: 'America/Chicago',
        squareFootage: 2500,
        treatmentRoomCount: 4,
        occupiedSince: '2020-01-15',
        acquiredDate: '2019-06-01',
        hours: [
          { dayOfWeek: 1, opensAt: '09:00', closesAt: '17:00', isClosed: false },
          { dayOfWeek: 0, opensAt: null, closesAt: null, isClosed: true },
        ],
      },
      createLocationRequestSchema,
      { baseLegacyKeys: locationCreateBodyLegacyKeys },
    )
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.clinicType).toBe('primary')
      expect(r.value.tenure).toBe('owned')
      expect(r.value.hasMortgage).toBe(true)
      expect(r.value.hours).toHaveLength(2)
    }
  })

  it('rejects invalid clinicType / tenure / timeZone keys', () => {
    expect(
      parseBody(
        { name: 'HQ', type: 'physical', clinicType: 'flagship' },
        createLocationRequestSchema,
        { baseLegacyKeys: locationCreateBodyLegacyKeys },
      ).ok,
    ).toBe(false)
    expect(
      parseBody(
        { name: 'HQ', type: 'physical', tenure: 'owned_with_mortgage' },
        createLocationRequestSchema,
        { baseLegacyKeys: locationCreateBodyLegacyKeys },
      ).ok,
    ).toBe(false)
    expect(
      parseBody(
        { name: 'HQ', type: 'physical', timeZone: 'Europe/London' },
        createLocationRequestSchema,
        { baseLegacyKeys: locationCreateBodyLegacyKeys },
      ).ok,
    ).toBe(false)
  })

  it('rejects bad hours entries', () => {
    expect(
      parseBody(
        {
          name: 'HQ',
          type: 'physical',
          hours: [{ dayOfWeek: 7, opensAt: '09:00', closesAt: '17:00', isClosed: false }],
        },
        createLocationRequestSchema,
        { baseLegacyKeys: locationCreateBodyLegacyKeys },
      ).ok,
    ).toBe(false)
    expect(
      parseBody(
        {
          name: 'HQ',
          type: 'physical',
          hours: [{ dayOfWeek: 1, opensAt: '9:00', closesAt: '17:00', isClosed: false }],
        },
        createLocationRequestSchema,
        { baseLegacyKeys: locationCreateBodyLegacyKeys },
      ).ok,
    ).toBe(false)
  })

  it('rejects negative squareFootage', () => {
    expect(
      parseBody({ name: 'HQ', type: 'physical', squareFootage: -1 }, createLocationRequestSchema, {
        baseLegacyKeys: locationCreateBodyLegacyKeys,
      }).ok,
    ).toBe(false)
  })

  it('rejects over-max treatmentRoomCount and squareFootage', () => {
    expect(
      parseBody(
        { name: 'HQ', type: 'physical', treatmentRoomCount: 1000 },
        createLocationRequestSchema,
        { baseLegacyKeys: locationCreateBodyLegacyKeys },
      ).ok,
    ).toBe(false)
    expect(
      parseBody(
        { name: 'HQ', type: 'physical', squareFootage: 10_000_001 },
        createLocationRequestSchema,
        { baseLegacyKeys: locationCreateBodyLegacyKeys },
      ).ok,
    ).toBe(false)
  })

  it('rejects open hours with null or inverted times', () => {
    expect(
      parseBody(
        {
          name: 'HQ',
          type: 'physical',
          hours: [{ dayOfWeek: 1, opensAt: null, closesAt: '17:00', isClosed: false }],
        },
        createLocationRequestSchema,
        { baseLegacyKeys: locationCreateBodyLegacyKeys },
      ).ok,
    ).toBe(false)
    expect(
      parseBody(
        {
          name: 'HQ',
          type: 'physical',
          hours: [{ dayOfWeek: 1, opensAt: '17:00', closesAt: '09:00', isClosed: false }],
        },
        createLocationRequestSchema,
        { baseLegacyKeys: locationCreateBodyLegacyKeys },
      ).ok,
    ).toBe(false)
  })

  it('rejects hours arrays longer than 21', () => {
    const hours = Array.from({ length: 22 }, (_, i) => ({
      dayOfWeek: i % 7,
      opensAt: '09:00',
      closesAt: '10:00',
      isClosed: false,
    }))
    expect(
      parseBody({ name: 'HQ', type: 'physical', hours }, createLocationRequestSchema, {
        baseLegacyKeys: locationCreateBodyLegacyKeys,
      }).ok,
    ).toBe(false)
  })

  it('patch accepts hours replace semantics', () => {
    const r = parseBody(
      {
        hours: [{ dayOfWeek: 2, opensAt: '10:00', closesAt: '14:00', isClosed: false }],
      },
      patchLocationRequestSchema,
      { baseLegacyKeys: locationPatchBodyLegacyKeys },
    )
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.hours).toHaveLength(1)
    }
  })

  it('patch accepts tagSlugs or operatingUnitSlug alone', () => {
    const tags = parseBody({ tagSlugs: ['ohio'] }, patchLocationRequestSchema, {
      baseLegacyKeys: locationPatchBodyLegacyKeys,
    })
    expect(tags.ok).toBe(true)
    if (tags.ok) {
      expect(tags.value.tagSlugs).toEqual(['ohio'])
      expect(tags.value.operatingUnitSlug).toBeUndefined()
    }

    const ou = parseBody({ operatingUnitSlug: 'core' }, patchLocationRequestSchema, {
      baseLegacyKeys: locationPatchBodyLegacyKeys,
    })
    expect(ou.ok).toBe(true)
    if (ou.ok) {
      expect(ou.value.operatingUnitSlug).toBe('core')
    }

    const clearOu = parseBody({ operatingUnitSlug: null }, patchLocationRequestSchema, {
      baseLegacyKeys: locationPatchBodyLegacyKeys,
    })
    expect(clearOu.ok).toBe(true)
    if (clearOu.ok) {
      expect(clearOu.value.operatingUnitSlug).toBeNull()
    }
  })
})
