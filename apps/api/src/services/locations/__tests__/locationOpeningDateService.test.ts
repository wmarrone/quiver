import { describe, expect, it, vi } from 'vitest'
import type { Location } from '../../../entities/Location'
import {
  persistCalculatedOpenedOnIfMissing,
  resolveEffectiveOpenedOn,
  utcMonthStartFromDate,
} from '../locationOpeningDateService'

describe('utcMonthStartFromDate', () => {
  it('normalizes to UTC first of month', () => {
    expect(utcMonthStartFromDate('2024-09-15')).toBe('2024-09-01')
    expect(utcMonthStartFromDate(new Date('2025-03-22T14:30:00.000Z'))).toBe('2025-03-01')
  })
})

describe('resolveEffectiveOpenedOn', () => {
  it('prefers stored opened_on', () => {
    expect(resolveEffectiveOpenedOn('2024-09-10', new Date('2025-01-15T10:00:00.000Z'))).toBe(
      '2024-09-01',
    )
  })

  it('falls back to first appointment month', () => {
    expect(resolveEffectiveOpenedOn(null, new Date('2025-03-18T10:00:00.000Z'))).toBe('2025-03-01')
  })

  it('returns null when no stored date or appointments', () => {
    expect(resolveEffectiveOpenedOn(null, null)).toBeNull()
  })
})

describe('persistCalculatedOpenedOnIfMissing', () => {
  it('writes first appointment month when opened_on is null', async () => {
    const update = vi.fn().mockResolvedValue({ affected: 1 })
    const dataSource = {
      getRepository: () => ({ update }),
    } as never

    const location = {
      id: 7,
      openedOn: null,
    } as Location

    await persistCalculatedOpenedOnIfMissing(
      dataSource,
      1,
      [location],
      new Map([[7, new Date('2025-03-18T10:00:00.000Z')]]),
    )

    expect(update).toHaveBeenCalledWith(
      { id: 7, orgId: 1, openedOn: expect.anything() },
      { openedOn: '2025-03-01' },
    )
    expect(location.openedOn).toBe('2025-03-01')
  })

  it('skips locations that already have opened_on', async () => {
    const update = vi.fn()
    const dataSource = {
      getRepository: () => ({ update }),
    } as never

    const location = {
      id: 7,
      openedOn: '2024-09-01',
    } as Location

    await persistCalculatedOpenedOnIfMissing(
      dataSource,
      1,
      [location],
      new Map([[7, new Date('2025-03-18T10:00:00.000Z')]]),
    )

    expect(update).not.toHaveBeenCalled()
  })

  it('does not mutate location when update is a no-op', async () => {
    const update = vi.fn().mockResolvedValue({ affected: 0 })
    const dataSource = {
      getRepository: () => ({ update }),
    } as never

    const location = {
      id: 7,
      openedOn: null,
    } as Location

    await persistCalculatedOpenedOnIfMissing(
      dataSource,
      1,
      [location],
      new Map([[7, new Date('2025-03-18T10:00:00.000Z')]]),
    )

    expect(update).toHaveBeenCalled()
    expect(location.openedOn).toBeNull()
  })
})
