import { describe, expect, it } from 'vitest'
import {
  createOpsLicenseRequestSchema,
  patchOpsLicenseRequestSchema,
} from '../schemas/opsLicense.js'

describe('opsLicense schemas', () => {
  it('accepts valid location-scoped create body', () => {
    const r = createOpsLicenseRequestSchema.safeParse({
      scope: 'location',
      locationSlug: 'abc123',
      licenseType: 'occupancy',
      licenseNumber: 'OCC-001',
    })
    expect(r.success).toBe(true)
  })

  it('accepts practice-scoped create with applies-to', () => {
    const r = createOpsLicenseRequestSchema.safeParse({
      scope: 'practice',
      licenseType: 'business_operating',
      licenseNumber: 'BUS-99',
      appliesToLocationSlugs: ['loc001'],
      status: 'active',
    })
    expect(r.success).toBe(true)
  })

  it('rejects location scope without locationSlug', () => {
    const r = createOpsLicenseRequestSchema.safeParse({
      scope: 'location',
      licenseType: 'sales_tax',
      licenseNumber: 'ST-1',
    })
    expect(r.success).toBe(false)
  })

  it('rejects practice scope with locationSlug', () => {
    const r = createOpsLicenseRequestSchema.safeParse({
      scope: 'practice',
      locationSlug: 'abc123',
      licenseType: 'sales_tax',
      licenseNumber: 'ST-1',
    })
    expect(r.success).toBe(false)
  })

  it('rejects empty licenseNumber', () => {
    const r = createOpsLicenseRequestSchema.safeParse({
      scope: 'practice',
      licenseType: 'dba',
      licenseNumber: '   ',
    })
    expect(r.success).toBe(false)
  })

  it('rejects empty patch', () => {
    const r = patchOpsLicenseRequestSchema.safeParse({})
    expect(r.success).toBe(false)
  })

  it('accepts a partial patch of scope=location without locationSlug (controller resolves it)', () => {
    const r = patchOpsLicenseRequestSchema.safeParse({ scope: 'location' })
    expect(r.success).toBe(true)
  })

  it('still rejects patch scope=practice with locationSlug', () => {
    const r = patchOpsLicenseRequestSchema.safeParse({
      scope: 'practice',
      locationSlug: 'abc123',
    })
    expect(r.success).toBe(false)
  })

  it('accepts the new license keys', () => {
    for (const licenseType of ['consumer_credit', 'alarm_permit']) {
      const r = createOpsLicenseRequestSchema.safeParse({
        scope: 'practice',
        licenseType,
        licenseNumber: 'LIC-1',
      })
      expect(r.success, licenseType).toBe(true)
    }
  })

  it('rejects an unknown, cross-vocabulary, or code-like license key', () => {
    for (const licenseType of [
      'not_a_license',
      'payer_agreement',
      'debt_financing',
      'oem_supply',
      'directors_officers',
      '12',
      '19',
      '20',
    ]) {
      const r = createOpsLicenseRequestSchema.safeParse({
        scope: 'practice',
        licenseType,
        licenseNumber: 'LIC-1',
      })
      expect(r.success, licenseType).toBe(false)
    }
  })

  it('rejects orgId on create', () => {
    const r = createOpsLicenseRequestSchema.safeParse({
      scope: 'practice',
      licenseType: 'dba',
      licenseNumber: 'DBA-1',
      orgId: 1,
    })
    expect(r.success).toBe(false)
  })
})
