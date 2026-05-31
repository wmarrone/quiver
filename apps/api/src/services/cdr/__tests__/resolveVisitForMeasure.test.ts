import { describe, expect, it } from 'vitest'
import type { CdrVisit } from '../../../entities/CdrVisit'
import { resolveVisitForMeasure } from '../resolveVisitForMeasure'

function visit(partial: Partial<CdrVisit> & { id: string }): CdrVisit {
  return partial as CdrVisit
}

describe('resolveVisitForMeasure', () => {
  it('matches in-progress visit window first', () => {
    const observedAt = new Date('2024-06-15T15:30:00.000Z')
    const match = visit({
      id: '1',
      slug: 'v1',
      scheduledAt: new Date('2024-06-15T14:00:00.000Z'),
      startedAt: new Date('2024-06-15T14:05:00.000Z'),
      endedAt: new Date('2024-06-15T16:00:00.000Z'),
    })
    const otherDay = visit({
      id: '2',
      slug: 'v2',
      scheduledAt: new Date('2024-06-15T15:00:00.000Z'),
      startedAt: null,
      endedAt: null,
    })
    expect(resolveVisitForMeasure(observedAt, [otherDay, match])?.slug).toBe('v1')
  })

  it('falls back to same-day scheduled visit', () => {
    const observedAt = new Date('2024-06-15T10:00:00.000Z')
    const sameDay = visit({
      id: '3',
      slug: 'v3',
      scheduledAt: new Date('2024-06-15T09:00:00.000Z'),
      startedAt: null,
      endedAt: null,
    })
    expect(resolveVisitForMeasure(observedAt, [sameDay])?.slug).toBe('v3')
  })

  it('returns null when ambiguous', () => {
    const observedAt = new Date('2024-06-15T10:00:00.000Z')
    const a = visit({
      id: '4',
      slug: 'a',
      scheduledAt: new Date('2024-06-15T09:00:00.000Z'),
    })
    const b = visit({
      id: '5',
      slug: 'b',
      scheduledAt: new Date('2024-06-15T11:00:00.000Z'),
    })
    expect(resolveVisitForMeasure(observedAt, [a, b])).toBeNull()
  })
})
