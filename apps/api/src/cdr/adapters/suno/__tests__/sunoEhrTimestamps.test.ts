import { describe, expect, it } from 'vitest'
import { parseEhrCreatedAt, parseEhrUpdatedAt } from '../sunoEhrTimestamps'
import { hashSunoPatientV1Payload } from '../sunoPatientHashRecipe'

describe('parseEhrCreatedAt', () => {
  it('reads created_at', () => {
    const d = parseEhrCreatedAt({ created_at: '2026-01-15T08:00:00.000Z' })
    expect(d?.toISOString()).toBe('2026-01-15T08:00:00.000Z')
  })

  it('falls back to created_on and inserted_at', () => {
    expect(parseEhrCreatedAt({ created_on: '2026-02-01T00:00:00.000Z' })?.toISOString()).toBe(
      '2026-02-01T00:00:00.000Z',
    )
    expect(parseEhrCreatedAt({ inserted_at: '2026-03-01T00:00:00.000Z' })?.toISOString()).toBe(
      '2026-03-01T00:00:00.000Z',
    )
  })

  it('returns null for invalid values', () => {
    expect(parseEhrCreatedAt({ created_at: '' })).toBeNull()
    expect(parseEhrCreatedAt({ created_at: 'not-a-date' })).toBeNull()
  })
})

describe('parseEhrUpdatedAt', () => {
  it('reads updated_at', () => {
    const d = parseEhrUpdatedAt({ updated_at: '2026-04-01T12:00:00.000Z' })
    expect(d?.toISOString()).toBe('2026-04-01T12:00:00.000Z')
  })
})

describe('hash stability with EHR timestamps', () => {
  it('ignores created_at and updated_at in patient hash', () => {
    const base = { id: 1, first_name: 'Jane', last_name: 'Doe' }
    const withTimestamps = {
      ...base,
      created_at: '2020-01-01T00:00:00.000Z',
      updated_at: '2026-06-06T00:00:00.000Z',
    }
    expect(hashSunoPatientV1Payload(base).hex).toBe(hashSunoPatientV1Payload(withTimestamps).hex)
  })
})
