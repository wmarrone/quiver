import { describe, expect, it } from 'vitest'
import { getMetadataArgsStorage } from 'typeorm'
import { LocationEhrLink } from '../../../entities/LocationEhrLink'
import { pickCdrPrimaryLocationLink } from '../findCdrPrimaryLocationLink'

function link(partial: Partial<LocationEhrLink>): LocationEhrLink {
  return {
    id: 1,
    isCdrPrimary: false,
    createdAt: new Date('2026-01-02T00:00:00.000Z'),
    ...partial,
  } as LocationEhrLink
}

describe('pickCdrPrimaryLocationLink', () => {
  it('returns null when there are no links', () => {
    expect(pickCdrPrimaryLocationLink([])).toBeNull()
  })

  it('returns the primary when one row is marked', () => {
    const older = link({
      id: 1,
      isCdrPrimary: false,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    })
    const primary = link({
      id: 2,
      isCdrPrimary: true,
      createdAt: new Date('2026-06-01T00:00:00.000Z'),
    })
    expect(pickCdrPrimaryLocationLink([older, primary])?.id).toBe(2)
  })

  it('falls back to the oldest created_at then id when no row is primary', () => {
    const newer = link({
      id: 8,
      isCdrPrimary: false,
      createdAt: new Date('2026-03-01T00:00:00.000Z'),
    })
    const older = link({
      id: 3,
      isCdrPrimary: false,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    })
    const sameTimeHigherId = link({
      id: 9,
      isCdrPrimary: false,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    })
    expect(pickCdrPrimaryLocationLink([newer, sameTimeHigherId, older])?.id).toBe(3)
  })
})

describe('LocationEhrLink generated primary unique', () => {
  it('stores IF(is_cdr_primary, ehr_id, NULL) as a STORED unique (org, ehr_system, that column)', () => {
    const generated = getMetadataArgsStorage().columns.find(
      (c) => c.target === LocationEhrLink && c.propertyName === 'cdrPrimaryEhrId',
    )
    expect(generated?.options.generatedType).toBe('STORED')
    expect(generated?.options.asExpression).toContain('is_cdr_primary')
    const unique = getMetadataArgsStorage().indices.find(
      (i) =>
        i.target === LocationEhrLink &&
        i.name === 'UQ_location_ehr_link_org_ehr_primary',
    )
    expect(unique?.unique).toBe(true)
    expect(unique?.columns).toEqual(['orgId', 'ehrSystem', 'cdrPrimaryEhrId'])
  })
})
