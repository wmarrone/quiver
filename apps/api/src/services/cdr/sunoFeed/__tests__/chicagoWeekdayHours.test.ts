import { describe, expect, it } from 'vitest'
import {
  chicagoTodayBoundsUtc,
  chicagoTodayOpenUtc,
  chicagoWallParts,
  chicagoWallToUtc,
  isChicagoWeekdayBusinessHours,
  nextChicagoHalfHourAfter,
  nextChicagoWeekdayOpen,
} from '../chicagoWeekdayHours'

describe('chicagoWeekdayHours', () => {
  it('QVR-247-AC2 / AC-32: treats Mon-Fri 06:00 inclusive to 21:00 exclusive Chicago as business hours', () => {
    // Tuesday 05:59 CDT (10:59Z) -> outside
    expect(isChicagoWeekdayBusinessHours(new Date('2026-09-15T10:59:00.000Z'))).toBe(false)
    // Tuesday 06:00 CDT (11:00Z) -> inside (inclusive open)
    const open = new Date('2026-09-15T11:00:00.000Z')
    expect(chicagoWallParts(open)).toMatchObject({ weekday: 'Tue', hour: 6, minute: 0 })
    expect(isChicagoWeekdayBusinessHours(open)).toBe(true)
    // Tuesday 20:59 CDT (2026-09-16T01:59Z) -> inside
    expect(isChicagoWeekdayBusinessHours(new Date('2026-09-16T01:59:00.000Z'))).toBe(true)
    // Tuesday 21:00 CDT (2026-09-16T02:00Z) -> outside (exclusive end)
    const close = new Date('2026-09-16T02:00:00.000Z')
    expect(chicagoWallParts(close)).toMatchObject({ weekday: 'Tue', hour: 21, minute: 0 })
    expect(isChicagoWeekdayBusinessHours(close)).toBe(false)
  })

  it('treats Saturday 10:00 Chicago and Sunday 10:00 Chicago as outside the window', () => {
    const sat = new Date('2026-09-12T15:00:00.000Z')
    expect(chicagoWallParts(sat).weekday).toBe('Sat')
    expect(isChicagoWeekdayBusinessHours(sat)).toBe(false)
    const sun = new Date('2026-09-13T15:00:00.000Z')
    expect(chicagoWallParts(sun).weekday).toBe('Sun')
    expect(isChicagoWeekdayBusinessHours(sun)).toBe(false)
  })

  it('covers spring-forward (CDT) and fall-back (CST) DST instants', () => {
    // Spring forward Sun 2026-03-08; Mon 2026-03-09 06:00 CDT = 11:00Z
    const sunSpring = new Date('2026-03-08T15:00:00.000Z')
    expect(chicagoWallParts(sunSpring)).toMatchObject({ weekday: 'Sun', hour: 10 })
    expect(isChicagoWeekdayBusinessHours(sunSpring)).toBe(false)
    const mondayCdt = chicagoWallToUtc(2026, 3, 9, 6, 0)
    expect(mondayCdt.toISOString()).toBe('2026-03-09T11:00:00.000Z')
    expect(chicagoWallParts(mondayCdt)).toMatchObject({ weekday: 'Mon', hour: 6, minute: 0 })

    // Fall back Sun 2026-11-01; Mon 2026-11-02 06:00 CST = 12:00Z
    const mondayCst = chicagoWallToUtc(2026, 11, 2, 6, 0)
    expect(mondayCst.toISOString()).toBe('2026-11-02T12:00:00.000Z')
    expect(chicagoWallParts(mondayCst)).toMatchObject({ weekday: 'Mon', hour: 6, minute: 0 })
    expect(chicagoTodayOpenUtc(new Date('2026-11-02T12:05:00.000Z')).toISOString()).toBe(
      '2026-11-02T12:00:00.000Z',
    )
    const bounds = chicagoTodayBoundsUtc(new Date('2026-11-02T12:05:00.000Z'))
    expect(bounds.startUtc.toISOString()).toBe('2026-11-02T06:00:00.000Z')
    expect(bounds.endUtc.toISOString()).toBe('2026-11-03T06:00:00.000Z')
  })

  it('next half-hour after 10:45 Chicago is 11:00, not 10:30', () => {
    const now = new Date('2026-09-15T15:45:00.000Z')
    expect(nextChicagoHalfHourAfter(now).toISOString()).toBe('2026-09-15T16:00:00.000Z')
  })

  it('next half-hour after 20:50 Chicago is 21:00', () => {
    const now = new Date('2026-09-16T01:50:00.000Z')
    expect(nextChicagoHalfHourAfter(now).toISOString()).toBe('2026-09-16T02:00:00.000Z')
  })

  it('next weekday open includes today when still before 06:00', () => {
    const now = new Date('2026-09-15T10:00:00.000Z') // Tue 05:00 CDT
    expect(chicagoWallParts(now)).toMatchObject({ weekday: 'Tue', hour: 5 })
    expect(nextChicagoWeekdayOpen(now).toISOString()).toBe('2026-09-15T11:00:00.000Z')
  })

  it('next weekday open after Friday 20:50 is Monday 06:00', () => {
    const now = new Date('2026-09-19T01:50:00.000Z') // Fri 20:50 CDT
    expect(chicagoWallParts(now)).toMatchObject({ weekday: 'Fri', hour: 20, minute: 50 })
    expect(nextChicagoWeekdayOpen(now).toISOString()).toBe('2026-09-21T11:00:00.000Z')
  })
})
