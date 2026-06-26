import {
  combineVcpHoursMinutes,
  formatVcpMinutesAsHoursMinutes,
  formatVcpMinutesForDisplay,
  snapVcpMinutesToQuarterHour,
  splitVcpMinutes,
  stepVcpMinutesByQuarterHour,
} from '@/components/vcp/vcpTimeFormat'
import { describe, expect, it } from 'vitest'

describe('formatVcpMinutesAsHoursMinutes', () => {
  it('formats null and zero', () => {
    expect(formatVcpMinutesAsHoursMinutes(null)).toBe('0m')
    expect(formatVcpMinutesAsHoursMinutes(0)).toBe('0m')
  })

  it('formats under one hour as minutes only', () => {
    expect(formatVcpMinutesAsHoursMinutes(45)).toBe('45m')
    expect(formatVcpMinutesAsHoursMinutes(52)).toBe('52m')
  })

  it('formats hours without remainder', () => {
    expect(formatVcpMinutesAsHoursMinutes(60)).toBe('1h')
    expect(formatVcpMinutesAsHoursMinutes(120)).toBe('2h')
  })

  it('formats hours with remainder', () => {
    expect(formatVcpMinutesAsHoursMinutes(105)).toBe('1h 45m')
    expect(formatVcpMinutesAsHoursMinutes(125)).toBe('2h 5m')
  })
})

describe('snapVcpMinutesToQuarterHour', () => {
  it('snaps to nearest quarter hour within an hour', () => {
    expect(snapVcpMinutesToQuarterHour(0)).toBe(0)
    expect(snapVcpMinutesToQuarterHour(7)).toBe(0)
    expect(snapVcpMinutesToQuarterHour(8)).toBe(15)
    expect(snapVcpMinutesToQuarterHour(52)).toBe(45)
    expect(snapVcpMinutesToQuarterHour(53)).toBe(0)
  })
})

describe('splitVcpMinutes', () => {
  it('returns zeros for null', () => {
    expect(splitVcpMinutes(null)).toEqual({ hours: 0, minutes: 0 })
  })

  it('snaps off-grid totals to nearest 15 minutes', () => {
    expect(splitVcpMinutes(50)).toEqual({ hours: 0, minutes: 45 })
    expect(splitVcpMinutes(53)).toEqual({ hours: 1, minutes: 0 })
  })

  it('preserves on-grid values', () => {
    expect(splitVcpMinutes(45)).toEqual({ hours: 0, minutes: 45 })
    expect(splitVcpMinutes(105)).toEqual({ hours: 1, minutes: 45 })
    expect(splitVcpMinutes(60)).toEqual({ hours: 1, minutes: 0 })
  })
})

describe('combineVcpHoursMinutes', () => {
  it('combines hours and minutes into total minutes', () => {
    expect(combineVcpHoursMinutes(0, 45)).toBe(45)
    expect(combineVcpHoursMinutes(1, 45)).toBe(105)
    expect(combineVcpHoursMinutes(0, 0)).toBe(0)
  })

  it('caps hours at max', () => {
    expect(combineVcpHoursMinutes(99, 30)).toBe(12 * 60 + 30)
  })
})

describe('stepVcpMinutesByQuarterHour', () => {
  it('steps null up to 15 and down stays null', () => {
    expect(stepVcpMinutesByQuarterHour(null, 1)).toBe(15)
    expect(stepVcpMinutesByQuarterHour(null, -1)).toBeNull()
  })

  it('steps by 15 minutes', () => {
    expect(stepVcpMinutesByQuarterHour(45, 1)).toBe(60)
    expect(stepVcpMinutesByQuarterHour(60, -1)).toBe(45)
  })

  it('steps down from 15 to 0 and from 0 to null', () => {
    expect(stepVcpMinutesByQuarterHour(15, -1)).toBe(0)
    expect(stepVcpMinutesByQuarterHour(0, -1)).toBeNull()
  })

  it('caps at max minutes', () => {
    expect(stepVcpMinutesByQuarterHour(12 * 60 + 45, 1)).toBe(12 * 60 + 45)
  })
})

describe('formatVcpMinutesForDisplay', () => {
  it('shows em dash for null', () => {
    expect(formatVcpMinutesForDisplay(null)).toBe('—')
  })
})
