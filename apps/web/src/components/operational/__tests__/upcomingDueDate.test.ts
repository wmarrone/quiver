import { classifyDueDateStatus, dueDateStatusText } from '@/components/operational/opsDueStatus'
import { buildOpsSignals, noticeDeadline } from '@/components/operational/opsSignals'
import { upcomingContractDue, upcomingLicenseDue } from '@/components/operational/upcomingDueDate'
import { PINNED_NOW } from '@/components/operational/__tests__/equipmentTestFixtures'
import {
  makeContract,
  makeLicense,
} from '@/components/operational/__tests__/upcomingDueTestFixtures'
import { afterEach, describe, expect, it, vi } from 'vitest'

describe('classifyDueDateStatus and dueDateStatusText (QVR-295-AC5, AC6, AC7)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('classifies overdue, due-soon, beyond-30, blank, unreadable, and deactivated rows', () => {
    expect(classifyDueDateStatus({ dueDate: '2026-06-10' }, PINNED_NOW)).toEqual({
      kind: 'overdue',
      daysUntil: -5,
      daysOverdue: 5,
    })
    expect(classifyDueDateStatus({ dueDate: '2026-06-14' }, PINNED_NOW)).toEqual({
      kind: 'overdue',
      daysUntil: -1,
      daysOverdue: 1,
    })
    expect(classifyDueDateStatus({ dueDate: '2026-06-15' }, PINNED_NOW)).toEqual({
      kind: 'due_soon',
      daysUntil: 0,
    })
    expect(classifyDueDateStatus({ dueDate: '2026-06-16' }, PINNED_NOW)).toEqual({
      kind: 'due_soon',
      daysUntil: 1,
    })
    expect(classifyDueDateStatus({ dueDate: '2026-07-15' }, PINNED_NOW)).toEqual({
      kind: 'due_soon',
      daysUntil: 30,
    })
    expect(classifyDueDateStatus({ dueDate: '2026-07-16' }, PINNED_NOW)).toEqual({
      kind: 'none',
      daysUntil: 31,
    })
    expect(classifyDueDateStatus({ dueDate: null }, PINNED_NOW)).toEqual({
      kind: 'none',
      daysUntil: null,
    })
    expect(classifyDueDateStatus({ dueDate: undefined }, PINNED_NOW)).toEqual({
      kind: 'none',
      daysUntil: null,
    })
    expect(classifyDueDateStatus({ dueDate: '' }, PINNED_NOW)).toEqual({
      kind: 'none',
      daysUntil: null,
    })
    expect(classifyDueDateStatus({ dueDate: 'not-a-date' }, PINNED_NOW)).toEqual({
      kind: 'none',
      daysUntil: null,
    })
    expect(
      classifyDueDateStatus(
        { dueDate: '2026-06-10', deactivatedAt: '2026-06-01T00:00:00.000Z' },
        PINNED_NOW,
      ),
    ).toEqual({ kind: 'none', daysUntil: null })
    expect(
      classifyDueDateStatus(
        { dueDate: '2026-06-20', deactivatedAt: '2026-06-01T00:00:00.000Z' },
        PINNED_NOW,
      ),
    ).toEqual({ kind: 'none', daysUntil: null })
  })

  it('flips from due_soon (0) to overdue (-1) across UTC midnight', () => {
    const beforeUtcMidnight = new Date('2026-06-15T23:59:59.999Z')
    const atUtcMidnight = new Date('2026-06-16T00:00:00.000Z')

    expect(classifyDueDateStatus({ dueDate: '2026-06-15' }, beforeUtcMidnight)).toEqual({
      kind: 'due_soon',
      daysUntil: 0,
    })
    expect(classifyDueDateStatus({ dueDate: '2026-06-15' }, atUtcMidnight)).toEqual({
      kind: 'overdue',
      daysUntil: -1,
      daysOverdue: 1,
    })
  })

  it('defaults now to the system clock when omitted', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(PINNED_NOW)

    expect(classifyDueDateStatus({ dueDate: '2026-06-15' })).toEqual({
      kind: 'due_soon',
      daysUntil: 0,
    })
  })

  it('formats accessible copy with caller prefix and singular/plural rule', () => {
    expect(
      dueDateStatusText({ kind: 'overdue', daysUntil: -3, daysOverdue: 3 }, 'Notice deadline:'),
    ).toBe('Notice deadline: overdue by 3 days')
    expect(
      dueDateStatusText({ kind: 'overdue', daysUntil: -1, daysOverdue: 1 }, 'Notice deadline:'),
    ).toBe('Notice deadline: overdue by 1 day')
    expect(dueDateStatusText({ kind: 'due_soon', daysUntil: 0 }, 'Notice deadline:')).toBe(
      'Notice deadline: due today',
    )
    expect(dueDateStatusText({ kind: 'due_soon', daysUntil: 1 }, 'Expires:')).toBe(
      'Expires: due in 1 day',
    )
    expect(dueDateStatusText({ kind: 'due_soon', daysUntil: 10 }, 'Expires:')).toBe(
      'Expires: due in 10 days',
    )
    expect(dueDateStatusText({ kind: 'due_soon', daysUntil: 1 }, 'Calibration')).toBe(
      'Calibration due in 1 day',
    )
    expect(dueDateStatusText({ kind: 'none', daysUntil: 31 }, 'End date:')).toBeNull()
    expect(dueDateStatusText({ kind: 'none', daysUntil: null }, 'End date:')).toBeNull()
  })
})

describe('upcomingContractDue (QVR-295-AC2, BH295S-1, BH295S-2)', () => {
  it('picks earliest of notice deadline, renewal date, and end date with R3 tie order', () => {
    expect(
      upcomingContractDue({
        endDate: '2026-08-01',
        cancellationNoticeDays: 60,
        renewalDate: '2026-07-01',
      }),
    ).toEqual({ isoDate: '2026-06-02', label: 'Notice deadline' })

    expect(
      upcomingContractDue({
        endDate: '2026-10-01',
        cancellationNoticeDays: 30,
        renewalDate: '2026-07-01',
      }),
    ).toEqual({ isoDate: '2026-07-01', label: 'Renewal' })

    expect(
      upcomingContractDue({
        endDate: '2026-07-01',
        cancellationNoticeDays: null,
        renewalDate: null,
      }),
    ).toEqual({ isoDate: '2026-07-01', label: 'End date' })

    expect(
      upcomingContractDue({
        endDate: '2026-07-01',
        cancellationNoticeDays: null,
        renewalDate: '2026-09-01',
      }),
    ).toEqual({ isoDate: '2026-07-01', label: 'End date' })

    expect(
      upcomingContractDue({
        endDate: '2026-08-01',
        cancellationNoticeDays: 31,
        renewalDate: '2026-07-01',
      }),
    ).toEqual({ isoDate: '2026-07-01', label: 'Notice deadline' })

    expect(
      upcomingContractDue({
        endDate: '2026-07-01',
        cancellationNoticeDays: null,
        renewalDate: '2026-07-01',
      }),
    ).toEqual({ isoDate: '2026-07-01', label: 'Renewal' })
  })

  it('ignores 0, fractional <1, negative, NaN, and blank notice days and handles missing end dates', () => {
    for (const noticeDays of [0, 0.5, -10, Number.NaN, null, undefined]) {
      expect(
        upcomingContractDue({
          endDate: '2026-07-01',
          cancellationNoticeDays: noticeDays,
          renewalDate: null,
        }),
      ).toEqual({ isoDate: '2026-07-01', label: 'End date' })
    }

    expect(
      upcomingContractDue({
        endDate: null,
        cancellationNoticeDays: 30,
        renewalDate: '2026-07-10',
      }),
    ).toEqual({ isoDate: '2026-07-10', label: 'Renewal' })

    expect(
      upcomingContractDue({
        endDate: null,
        cancellationNoticeDays: 30,
        renewalDate: null,
      }),
    ).toBeNull()

    expect(
      upcomingContractDue({
        endDate: null,
        cancellationNoticeDays: null,
        renewalDate: null,
      }),
    ).toBeNull()
  })

  it('returns null for unreadable stored dates and normalizes readable prefixes (BH295S-2)', () => {
    expect(
      upcomingContractDue({
        endDate: 'not-a-date',
        cancellationNoticeDays: 30,
        renewalDate: '   ',
      }),
    ).toBeNull()

    expect(
      upcomingContractDue({
        endDate: '2026-99-99',
        cancellationNoticeDays: null,
        renewalDate: null,
      }),
    ).toBeNull()

    expect(
      upcomingContractDue({
        endDate: 'not-a-date',
        cancellationNoticeDays: null,
        renewalDate: '2026-07-01T10:00:00.000Z',
      }),
    ).toEqual({ isoDate: '2026-07-01', label: 'Renewal' })
  })
})

describe('upcomingLicenseDue (QVR-295-AC3, BH295S-2)', () => {
  it('prefers expiration over earlier renewal, falls back to renewal, and rejects unreadable dates', () => {
    expect(upcomingLicenseDue({ expirationDate: '2026-09-01', renewalDate: '2026-07-01' })).toEqual(
      { isoDate: '2026-09-01', label: 'Expires' },
    )

    expect(upcomingLicenseDue({ expirationDate: '2026-07-01', renewalDate: null })).toEqual({
      isoDate: '2026-07-01',
      label: 'Expires',
    })

    expect(upcomingLicenseDue({ expirationDate: null, renewalDate: '2026-07-01' })).toEqual({
      isoDate: '2026-07-01',
      label: 'Renewal',
    })

    expect(upcomingLicenseDue({ expirationDate: null, renewalDate: null })).toBeNull()

    expect(upcomingLicenseDue({ expirationDate: 'not-a-date', renewalDate: '2026-07-01' })).toEqual(
      { isoDate: '2026-07-01', label: 'Renewal' },
    )

    expect(
      upcomingLicenseDue({ expirationDate: 'not-a-date', renewalDate: '2026-99-99' }),
    ).toBeNull()
  })
})

describe('unchanged noticeDeadline and attention-panel critical threshold (QVR-295-AC9)', () => {
  it('keeps noticeDeadline 0-day behavior and 10-day critical severity in buildOpsSignals', () => {
    expect(noticeDeadline({ endDate: '2026-07-01', cancellationNoticeDays: 0 })).toBe('2026-07-01')

    const signals = buildOpsSignals(
      {
        locations: [],
        contracts: [
          makeContract({
            id: 1,
            slug: 'c-end-10d',
            vendorName: 'End10 Vendor',
            endDate: '2026-06-25',
          }),
          makeContract({
            id: 2,
            slug: 'c-notice-10d',
            vendorName: 'Notice10 Vendor',
            endDate: '2026-07-25',
            cancellationNoticeDays: 30,
          }),
        ],
        licenses: [
          makeLicense({
            id: 1,
            slug: 'l-exp-10d',
            licenseNumber: 'LIC-10D',
            expirationDate: '2026-06-25',
          }),
        ],
        equipment: [],
      },
      {},
      PINNED_NOW,
    )

    expect(signals.attention.find((a) => a.id === 'contract:c-end-10d')?.severity).toBe('critical')
    expect(signals.attention.find((a) => a.id === 'notice:c-notice-10d')?.severity).toBe('critical')
    expect(signals.attention.find((a) => a.id === 'license:l-exp-10d')?.severity).toBe('critical')
    expect(classifyDueDateStatus({ dueDate: '2026-06-25' }, PINNED_NOW)).toEqual({
      kind: 'due_soon',
      daysUntil: 10,
    })
  })
})
