import { describe, expect, it } from 'vitest'
import {
  chicagoWallParts,
  chicagoWallToUtc,
  isChicagoWeekdayBusinessHours,
  nextChicagoHalfHourAfter,
  nextChicagoWeekdayOpen,
} from '../chicagoWeekdayHours'

describe('chicagoWeekdayHours', () => {
  it('treats Tuesday 10:00 Chicago as inside the weekday window', () => {
    const now = new Date('2026-09-15T15:00:00.000Z')
    expect(chicagoWallParts(now)).toMatchObject({ weekday: 'Tue', hour: 10, minute: 0 })
    expect(isChicagoWeekdayBusinessHours(now)).toBe(true)
  })

  it('treats Tuesday 18:00 Chicago as outside the window (exclusive end)', () => {
    const now = new Date('2026-09-15T23:00:00.000Z')
    expect(chicagoWallParts(now)).toMatchObject({ weekday: 'Tue', hour: 18, minute: 0 })
    expect(isChicagoWeekdayBusinessHours(now)).toBe(false)
  })

  it('treats Saturday 10:00 Chicago as outside the window', () => {
    const now = new Date('2026-09-12T15:00:00.000Z')
    expect(chicagoWallParts(now).weekday).toBe('Sat')
    expect(isChicagoWeekdayBusinessHours(now)).toBe(false)
  })

  it('covers a post-spring-forward DST instant', () => {
    const now = new Date('2026-03-08T15:00:00.000Z')
    expect(chicagoWallParts(now)).toMatchObject({ weekday: 'Sun', hour: 10 })
    expect(isChicagoWeekdayBusinessHours(now)).toBe(false)
    const mondayOpen = chicagoWallToUtc(2026, 3, 9, 8, 0)
    expect(chicagoWallParts(mondayOpen)).toMatchObject({ weekday: 'Mon', hour: 8, minute: 0 })
  })

  it('next half-hour after 10:45 Chicago is 11:00, not 10:30', () => {
    const now = new Date('2026-09-15T15:45:00.000Z')
    expect(nextChicagoHalfHourAfter(now).toISOString()).toBe('2026-09-15T16:00:00.000Z')
  })

  it('next half-hour after 17:50 Chicago is 18:00', () => {
    const now = new Date('2026-09-15T22:50:00.000Z')
    expect(nextChicagoHalfHourAfter(now).toISOString()).toBe('2026-09-15T23:00:00.000Z')
  })

  it('next weekday open includes today when still before 08:00', () => {
    const now = new Date('2026-09-15T12:00:00.000Z')
    expect(chicagoWallParts(now)).toMatchObject({ weekday: 'Tue', hour: 7 })
    expect(nextChicagoWeekdayOpen(now).toISOString()).toBe('2026-09-15T13:00:00.000Z')
  })

  it('next weekday open after Friday 17:50 is Monday 08:00', () => {
    const now = new Date('2026-09-18T22:50:00.000Z')
    expect(chicagoWallParts(now).weekday).toBe('Fri')
    expect(nextChicagoWeekdayOpen(now).toISOString()).toBe('2026-09-21T13:00:00.000Z')
  })
})
