import { describe, expect, it } from 'vitest'
import {
  createStaffLicenseRequestSchema,
  patchStaffLicenseRequestSchema,
  staffIncludeDeactivatedQuerySchema,
  staffLicenseFormSchema,
  staffLicenseRenewalsQuerySchema,
  staffListQuerySchema,
} from '../index.js'

describe('staff license schemas (QVR-152-UNIT-02)', () => {
  it('accepts valid create and patch payloads and normalizes state to uppercase', () => {
    const created = createStaffLicenseRequestSchema.safeParse({
      state: ' tx ',
      licenseType: 'audiologist',
      licenseNumber: ' AUD-998877 ',
      issuingAuthority: 'TDLR',
      issuedOn: '2025-01-15',
      expiresOn: '2027-01-15',
      renewsOn: '2026-12-01',
      status: 'active',
      notes: 'Renewal packet in progress',
    })
    expect(created.success).toBe(true)
    if (created.success) {
      expect(created.data.state).toBe('TX')
      expect(created.data.licenseNumber).toBe('AUD-998877')
    }

    const patched = patchStaffLicenseRequestSchema.safeParse({
      status: 'pending_renewal',
      renewsOn: null,
    })
    expect(patched.success).toBe(true)
  })

  it('rejects invalid state, type, status, licenseNumber, and dates with fixed messages (no input echo)', () => {
    const sentinel = 'SECRET_BAD_VALUE_999'

    const badState = createStaffLicenseRequestSchema.safeParse({
      state: sentinel,
      licenseType: 'audiologist',
      licenseNumber: 'AUD-1',
    })
    expect(badState.success).toBe(false)
    if (!badState.success) {
      const msg = badState.error.issues.map((i) => i.message).join(' | ')
      expect(msg).toBe('State is not valid')
      expect(msg).not.toContain(sentinel)
    }

    const badType = createStaffLicenseRequestSchema.safeParse({
      state: 'TX',
      licenseType: sentinel,
      licenseNumber: 'AUD-1',
    })
    expect(badType.success).toBe(false)
    if (!badType.success) {
      const msg = badType.error.issues.map((i) => i.message).join(' | ')
      expect(msg).toBe('License type is not valid')
      expect(msg).not.toContain(sentinel)
    }

    const badStatus = createStaffLicenseRequestSchema.safeParse({
      state: 'TX',
      licenseType: 'audiologist',
      licenseNumber: 'AUD-1',
      status: sentinel,
    })
    expect(badStatus.success).toBe(false)
    if (!badStatus.success) {
      const msg = badStatus.error.issues.map((i) => i.message).join(' | ')
      expect(msg).toBe('License status is not valid')
      expect(msg).not.toContain(sentinel)
    }

    const emptyNum = createStaffLicenseRequestSchema.safeParse({
      state: 'TX',
      licenseType: 'audiologist',
      licenseNumber: '   ',
    })
    expect(emptyNum.success).toBe(false)
    if (!emptyNum.success) {
      expect(emptyNum.error.issues[0]?.message).toBe('License number is required')
    }

    const longNumVal = 'X'.repeat(101)
    const longNum = createStaffLicenseRequestSchema.safeParse({
      state: 'TX',
      licenseType: 'audiologist',
      licenseNumber: longNumVal,
    })
    expect(longNum.success).toBe(false)
    if (!longNum.success) {
      const msg = longNum.error.issues[0]?.message ?? ''
      expect(msg).toBe('License number is too long')
      expect(msg).not.toContain(longNumVal)
    }

    const badOrder = createStaffLicenseRequestSchema.safeParse({
      state: 'TX',
      licenseType: 'audiologist',
      licenseNumber: 'AUD-1',
      issuedOn: '2027-06-01',
      expiresOn: '2026-06-01',
    })
    expect(badOrder.success).toBe(false)
    if (!badOrder.success) {
      expect(badOrder.error.issues[0]?.message).toBe(
        'Expiration date must be on or after issued date',
      )
    }

    const badCalendarDate = createStaffLicenseRequestSchema.safeParse({
      state: 'TX',
      licenseType: 'audiologist',
      licenseNumber: 'AUD-1',
      expiresOn: '2026-02-31',
    })
    expect(badCalendarDate.success).toBe(false)

    expect(patchStaffLicenseRequestSchema.safeParse({}).success).toBe(false)
  })

  it('enforces .strict() and fixed messages on all staff query schemas', () => {
    expect(staffListQuerySchema.safeParse({ practiceSlug: 'prac1', q: 'jane' }).success).toBe(true)
    expect(staffListQuerySchema.safeParse({ practiceSlug: 'prac1', unknownKey: '1' }).success).toBe(
      false,
    )

    expect(
      staffLicenseRenewalsQuerySchema.safeParse({
        practiceSlug: 'prac1',
        locationSlug: 'loc1',
        state: 'ca',
        windowDays: '60',
      }).success,
    ).toBe(true)
    expect(
      staffLicenseRenewalsQuerySchema.safeParse({ windowDays: '90', extra: 'nope' }).success,
    ).toBe(false)

    const badWindow = staffLicenseRenewalsQuerySchema.safeParse({ windowDays: '45_BAD' })
    expect(badWindow.success).toBe(false)
    if (!badWindow.success) {
      const msg = badWindow.error.issues.map((i) => i.message).join(' | ')
      expect(msg).toBe('Window is not valid')
      expect(msg).not.toContain('45_BAD')
    }

    expect(staffIncludeDeactivatedQuerySchema.safeParse({}).success).toBe(true)
    expect(
      staffIncludeDeactivatedQuerySchema.safeParse({ includeDeactivated: 'true' }).success,
    ).toBe(true)
    expect(
      staffIncludeDeactivatedQuerySchema.safeParse({ includeDeactivated: 'false' }).success,
    ).toBe(true)
    expect(
      staffIncludeDeactivatedQuerySchema.safeParse({ includeDeactivated: 'true', extra: '1' })
        .success,
    ).toBe(false)
    const badInc = staffIncludeDeactivatedQuerySchema.safeParse({
      includeDeactivated: 'YES_SECRET',
    })
    expect(badInc.success).toBe(false)
    if (!badInc.success) {
      const msg = badInc.error.issues.map((i) => i.message).join(' | ')
      expect(msg).toBe('includeDeactivated is not valid')
      expect(msg).not.toContain('YES_SECRET')
    }
  })

  it('validates staffLicenseFormSchema for UI forms', () => {
    expect(
      staffLicenseFormSchema.safeParse({
        state: 'TX',
        licenseType: 'hearing_aid_dispenser',
        licenseNumber: 'HAD-100',
        status: 'active',
        issuedOn: '2025-01-01',
        expiresOn: '2026-01-01',
      }).success,
    ).toBe(true)

    expect(
      staffLicenseFormSchema.safeParse({
        state: 'TX',
        licenseType: 'audiologist',
        licenseNumber: 'AUD-100',
        status: 'active',
        issuedOn: '2027-01-01',
        expiresOn: '2026-01-01',
      }).success,
    ).toBe(false)
  })
})
