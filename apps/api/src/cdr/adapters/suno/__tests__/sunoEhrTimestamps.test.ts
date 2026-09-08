import { describe, expect, it } from 'vitest'
import {
  applyFeedEhrTimestamps,
  parseEhrCreatedAt,
  parseEhrUpdatedAt,
  parseFeedEhrCreatedAt,
  parseFeedEhrUpdatedAt,
  parseNaiveUtcDateTime,
} from '../sunoEhrTimestamps'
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

describe('parseNaiveUtcDateTime', () => {
  it('treats a naive CSV datetime as UTC, not host local', () => {
    const d = parseNaiveUtcDateTime('2026-09-08 04:01:51')
    expect(d?.toISOString()).toBe('2026-09-08T04:01:51.000Z')
  })

  it('keeps an explicit Z instant', () => {
    expect(parseNaiveUtcDateTime('2026-09-08T04:01:51.000Z')?.toISOString()).toBe(
      '2026-09-08T04:01:51.000Z',
    )
  })
})

describe('feed timestamp aliases', () => {
  it('parses patient_updated_at as naive UTC', () => {
    expect(parseFeedEhrUpdatedAt({ patient_updated_at: '2026-09-08 04:01:51' })?.toISOString()).toBe(
      '2026-09-08T04:01:51.000Z',
    )
  })

  it('parses appointment_created_at as naive UTC', () => {
    expect(
      parseFeedEhrCreatedAt({ appointment_created_at: '2026-09-08 04:01:51' })?.toISOString(),
    ).toBe('2026-09-08T04:01:51.000Z')
  })

  it('applyFeedEhrTimestamps writes both instants', () => {
    const out: { ehrCreatedAt?: Date | null; ehrUpdatedAt?: Date | null } = {}
    applyFeedEhrTimestamps(
      {
        sale_item_created_at: '2026-09-08 04:01:51',
        sale_item_updated_at: '2026-09-08 05:00:00',
      },
      out,
    )
    expect(out.ehrCreatedAt?.toISOString()).toBe('2026-09-08T04:01:51.000Z')
    expect(out.ehrUpdatedAt?.toISOString()).toBe('2026-09-08T05:00:00.000Z')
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
