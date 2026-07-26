import { describe, expect, it } from 'vitest'
import {
  CLINIC_TYPE_BY_CODE,
  CLINIC_TYPE_BY_KEY,
  CLINIC_TYPES,
  DAY_OF_WEEK_BY_CODE,
  DAYS_OF_WEEK,
  isClinicTypeKey,
  isDayOfWeekCode,
  isDayOfWeekKey,
  isLocationTenureKey,
  isOperatingScheduleKey,
  isOperationalStatusKey,
  isUsTimeZoneId,
  LOCATION_TENURE_BY_CODE,
  LOCATION_TENURE_BY_KEY,
  LOCATION_TENURES,
  OPERATING_SCHEDULE_BY_CODE,
  OPERATING_SCHEDULES,
  OPERATIONAL_STATUS_BY_CODE,
  OPERATIONAL_STATUSES,
  US_TIME_ZONES,
} from '../index.js'

describe('location operational vocabularies', () => {
  it('clinic types round-trip by code and key', () => {
    expect(CLINIC_TYPES).toHaveLength(3)
    for (const t of CLINIC_TYPES) {
      expect(CLINIC_TYPE_BY_CODE.get(t.code)?.key).toBe(t.key)
      expect(CLINIC_TYPE_BY_KEY.get(t.key)?.code).toBe(t.code)
      expect(isClinicTypeKey(t.key)).toBe(true)
    }
    expect(isClinicTypeKey('warehouse')).toBe(false)
  })

  it('tenures are leased and owned only', () => {
    expect(LOCATION_TENURES.map((t) => t.key)).toEqual(['leased', 'owned'])
    expect(LOCATION_TENURE_BY_CODE.get(1)?.key).toBe('leased')
    expect(LOCATION_TENURE_BY_KEY.get('owned')?.code).toBe(2)
    expect(isLocationTenureKey('owned_with_mortgage')).toBe(false)
  })

  it('operating schedules and operational statuses map correctly', () => {
    expect(OPERATING_SCHEDULE_BY_CODE.get(1)?.key).toBe('full_time')
    expect(isOperatingScheduleKey('part_time')).toBe(true)
    expect(OPERATIONAL_STATUS_BY_CODE.get(2)?.key).toBe('active')
    expect(isOperationalStatusKey('closed')).toBe(true)
    expect(OPERATIONAL_STATUSES).toHaveLength(3)
    expect(OPERATING_SCHEDULES).toHaveLength(2)
  })

  it('days of week match JS getDay (0=Sunday … 6=Saturday)', () => {
    expect(DAYS_OF_WEEK).toHaveLength(7)
    expect(DAY_OF_WEEK_BY_CODE.get(0)?.key).toBe('sunday')
    expect(DAY_OF_WEEK_BY_CODE.get(6)?.key).toBe('saturday')
    expect(isDayOfWeekCode(0)).toBe(true)
    expect(isDayOfWeekCode(7)).toBe(false)
    expect(isDayOfWeekKey('monday')).toBe(true)
  })

  it('US time zones are IANA ids', () => {
    expect(US_TIME_ZONES.some((t) => t.id === 'America/Chicago')).toBe(true)
    expect(isUsTimeZoneId('America/New_York')).toBe(true)
    expect(isUsTimeZoneId('Europe/London')).toBe(false)
  })
})
