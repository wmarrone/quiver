import { describe, expect, it } from 'vitest'
import {
  LICENSE_CRITICAL_DAYS,
  LICENSE_INFO_DAYS,
  LICENSE_WARNING_DAYS,
  daysUntilIsoDate,
  effectiveLicenseDueDate,
  severityForLicenseDays,
  staffLicenseRenewalBucket,
  staffLicenseSignal,
} from '../index.js'

describe('licensureSignals (QVR-152-UNIT-03)', () => {
  const now = new Date('2026-06-01T12:00:00.000Z')

  it('picks the earlier of renewsOn and expiresOn, handles single-date and neither-set cases', () => {
    expect(effectiveLicenseDueDate({ renewsOn: '2026-07-01', expiresOn: '2026-08-01' })).toBe(
      '2026-07-01',
    )
    expect(effectiveLicenseDueDate({ renewsOn: '2026-09-01', expiresOn: '2026-07-15' })).toBe(
      '2026-07-15',
    )
    expect(effectiveLicenseDueDate({ renewsOn: '2026-07-01', expiresOn: null })).toBe('2026-07-01')
    expect(effectiveLicenseDueDate({ renewsOn: null, expiresOn: '2026-08-01' })).toBe('2026-08-01')
    expect(effectiveLicenseDueDate({ renewsOn: null, expiresOn: null })).toBeNull()
  })

  it('computes exact threshold boundaries 14/15, 30/31, 90/91 and overdue days', () => {
    expect(LICENSE_CRITICAL_DAYS).toBe(14)
    expect(LICENSE_WARNING_DAYS).toBe(30)
    expect(LICENSE_INFO_DAYS).toBe(90)

    expect(daysUntilIsoDate('2026-05-31', now)).toBe(-1)
    expect(severityForLicenseDays(-1)).toBe('critical')
    expect(severityForLicenseDays(0)).toBe('critical')
    expect(severityForLicenseDays(14)).toBe('critical')
    expect(severityForLicenseDays(15)).toBe('warning')
    expect(severityForLicenseDays(30)).toBe('warning')
    expect(severityForLicenseDays(31)).toBe('info')
    expect(severityForLicenseDays(90)).toBe('info')
    expect(severityForLicenseDays(91)).toBeNull()
    expect(severityForLicenseDays(null)).toBeNull()
  })

  it('marks expired status as critical even when dates are >90 days out or absent', () => {
    const sigFar = staffLicenseSignal(
      { status: 'expired', renewsOn: null, expiresOn: '2027-06-01' },
      now,
    )
    expect(sigFar.dueDate).toBe('2027-06-01')
    expect(sigFar.daysUntil).toBe(365)
    expect(sigFar.severity).toBe('critical')

    const sigNone = staffLicenseSignal({ status: 'expired', renewsOn: null, expiresOn: null }, now)
    expect(sigNone.dueDate).toBeNull()
    expect(sigNone.daysUntil).toBeNull()
    expect(sigNone.severity).toBe('critical')

    expect(
      staffLicenseSignal(
        { status: 'active', renewsOn: '2026-06-15', expiresOn: '2026-12-01' },
        now,
      ),
    ).toEqual({
      dueDate: '2026-06-15',
      daysUntil: 14,
      severity: 'critical',
    })
  })

  it('classifies renewals KPI buckets on the shared 14/15, 30/31, 90/91 boundaries and tolerates leading-date timestamps', () => {
    expect(daysUntilIsoDate('2026-06-15T18:30:00.000Z', now)).toBe(14)

    expect(staffLicenseRenewalBucket('expired', 365)).toBe('expiredOrOverdue')
    expect(staffLicenseRenewalBucket('expired', null)).toBe('expiredOrOverdue')
    expect(staffLicenseRenewalBucket('active', -1)).toBe('expiredOrOverdue')
    expect(staffLicenseRenewalBucket('active', 0)).toBe('dueWithin14Days')
    expect(staffLicenseRenewalBucket('active', 14)).toBe('dueWithin14Days')
    expect(staffLicenseRenewalBucket('active', 15)).toBe('dueWithin30Days')
    expect(staffLicenseRenewalBucket('active', 30)).toBe('dueWithin30Days')
    expect(staffLicenseRenewalBucket('active', 31)).toBe('dueWithin90Days')
    expect(staffLicenseRenewalBucket('active', 90)).toBe('dueWithin90Days')
    expect(staffLicenseRenewalBucket('active', 91)).toBeNull()
    expect(staffLicenseRenewalBucket('active', null)).toBeNull()
  })
})
