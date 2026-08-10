import { describe, expect, it } from 'vitest'
import {
  createLocationRequestSchema,
  locationFormSchema,
  patchLocationRequestSchema,
} from '../schemas/locations.js'
import { contactFormSchema, createContactRequestSchema } from '../schemas/contacts.js'
import { createVendorRequestSchema, vendorFormSchema } from '../schemas/vendors.js'
import { patchOrgProfileRequestSchema } from '../schemas/orgProfile.js'
import {
  createVendorContractRequestSchema,
  vendorContractFormSchema,
} from '../schemas/vendorContract.js'
import {
  createOpsLicenseRequestSchema,
  opsLicenseFormSchema,
} from '../schemas/opsLicense.js'

describe('createLocationRequestSchema normalization', () => {
  it('normalizes phone to E.164, state to code, postal to ZIP+4, website, taxId', () => {
    const r = createLocationRequestSchema.safeParse({
      name: '  Main   Street  ',
      type: 'physical',
      state: 'Ohio',
      postalCode: '432151234',
      phone: '(614) 555-1234 x203',
      phoneExt: '203',
      website: 'Example.COM/',
      taxId: '12-3456789',
      email: 'Desk@Clinic.Example',
      phoneType: 'work',
    })
    expect(r.success).toBe(true)
    if (!r.success) return
    expect(r.data.name).toBe('Main Street')
    expect(r.data.state).toBe('OH')
    expect(r.data.postalCode).toBe('43215-1234')
    expect(r.data.phone).toBe('+16145551234')
    expect(r.data.phoneExt).toBe('203')
    expect(r.data.website).toBe('https://example.com')
    expect(r.data.taxId).toBe('123456789')
    expect(r.data.email).toBe('desk@clinic.example')
    expect(r.data.phoneType).toBe('work')
  })

  it('promotes inline phone extension into phoneExt when phoneExt is omitted', () => {
    const r = createLocationRequestSchema.safeParse({
      name: 'Clinic',
      type: 'physical',
      phone: '(614) 555-1234 x203',
    })
    expect(r.success).toBe(true)
    if (!r.success) return
    expect(r.data.phone).toBe('+16145551234')
    expect(r.data.phoneExt).toBe('203')
  })

  it('keeps explicit phoneExt over inline extension in phone', () => {
    const r = createLocationRequestSchema.safeParse({
      name: 'Clinic',
      type: 'physical',
      phone: '(614) 555-1234 x203',
      phoneExt: '99',
    })
    expect(r.success).toBe(true)
    if (!r.success) return
    expect(r.data.phone).toBe('+16145551234')
    expect(r.data.phoneExt).toBe('99')
  })

  it('does not promote inline ext when phoneExt is explicitly null', () => {
    const r = patchLocationRequestSchema.safeParse({
      phone: '(614) 555-1234 x203',
      phoneExt: null,
    })
    expect(r.success).toBe(true)
    if (!r.success) return
    expect(r.data.phone).toBe('+16145551234')
    expect(r.data.phoneExt).toBeNull()
  })

  it('rejects invalid US state when country is US', () => {
    expect(
      createLocationRequestSchema.safeParse({
        name: 'X',
        type: 'physical',
        state: 'ZZ',
        country: 'US',
      }).success,
    ).toBe(false)
  })

  it('allows free-text state when country is not US', () => {
    const r = createLocationRequestSchema.safeParse({
      name: 'X',
      type: 'physical',
      state: 'Ontario',
      postalCode: 'M5V 2T6',
      country: 'CA',
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.state).toBe('Ontario')
      expect(r.data.postalCode).toBe('M5V 2T6')
    }
  })
})

describe('patchLocationRequestSchema', () => {
  it('accepts clearing phone and email', () => {
    const r = patchLocationRequestSchema.safeParse({ phone: null, email: null })
    expect(r.success).toBe(true)
  })
})

describe('locationFormSchema', () => {
  it('promotes inline phone ext and normalizes address for US', () => {
    const r = locationFormSchema.safeParse({
      name: 'Main Clinic',
      type: 'physical',
      country: 'US',
      state: 'ohio',
      postalCode: '43215',
      phone: '6145551234 ext. 12',
      phoneExt: '',
    })
    expect(r.success).toBe(true)
    if (!r.success) return
    expect(r.data.phone).toBe('+16145551234')
    expect(r.data.phoneExt).toBe('12')
    expect(r.data.state).toBe('OH')
  })
})

describe('createContactRequestSchema phone', () => {
  it('normalizes phone and phoneExt', () => {
    const r = createContactRequestSchema.safeParse({
      firstName: 'Jane',
      lastName: 'Doe',
      phone: '6145551234',
      phoneExt: '12',
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.phone).toBe('+16145551234')
      expect(r.data.phoneExt).toBe('12')
    }
  })

  it('promotes inline extension when phoneExt omitted', () => {
    const r = createContactRequestSchema.safeParse({
      firstName: 'Jane',
      lastName: 'Doe',
      phone: '614-555-1234#44',
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.phone).toBe('+16145551234')
      expect(r.data.phoneExt).toBe('44')
    }
  })
})

describe('contactFormSchema', () => {
  it('trims prefix/suffix and promotes phone ext from empty phoneExt', () => {
    const r = contactFormSchema.safeParse({
      prefix: '  Dr  ',
      firstName: 'Jane',
      lastName: 'Doe',
      suffix: '  PhD  ',
      phone: '(614) 555-0000 x7',
      phoneExt: '',
    })
    expect(r.success).toBe(true)
    if (!r.success) return
    expect(r.data.prefix).toBe('Dr')
    expect(r.data.suffix).toBe('PhD')
    expect(r.data.phone).toBe('+16145550000')
    expect(r.data.phoneExt).toBe('7')
  })

  it('treats empty email/phone as null so inline create forms can submit', () => {
    const r = contactFormSchema.safeParse({
      prefix: '',
      firstName: 'Carol',
      lastName: 'New',
      suffix: '',
      email: '',
      phone: '',
      phoneExt: '',
      title: '',
      notes: '',
    })
    expect(r.success).toBe(true)
    if (!r.success) return
    expect(r.data.email).toBeNull()
    expect(r.data.phone).toBeNull()
    expect(r.data.phoneExt).toBeNull()
  })
})

describe('createVendorRequestSchema', () => {
  it('normalizes website and phone', () => {
    const r = createVendorRequestSchema.safeParse({
      name: 'Acme',
      website: 'acme.example.com/path',
      phone: '+1 614 555 9999',
      state: 'oh',
      postalCode: '43215',
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.website).toBe('https://acme.example.com/path')
      expect(r.data.phone).toBe('+16145559999')
      expect(r.data.state).toBe('OH')
    }
  })
})

describe('vendorFormSchema', () => {
  it('normalizes website and promotes phone ext', () => {
    const r = vendorFormSchema.safeParse({
      name: 'Acme',
      country: 'US',
      website: 'Acme.Example.COM/',
      phone: '6145551234 x9',
      phoneExt: '',
    })
    expect(r.success).toBe(true)
    if (!r.success) return
    expect(r.data.website).toBe('https://acme.example.com')
    expect(r.data.phone).toBe('+16145551234')
    expect(r.data.phoneExt).toBe('9')
  })
})

describe('patchOrgProfileRequestSchema', () => {
  it('normalizes taxId and hq address for US', () => {
    const r = patchOrgProfileRequestSchema.safeParse({
      taxId: '98-7654321',
      hqState: 'California',
      hqPostalCode: '90210',
      hqCountry: 'US',
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.taxId).toBe('987654321')
      expect(r.data.hqState).toBe('CA')
      expect(r.data.hqPostalCode).toBe('90210')
    }
  })
})

describe('portalUrl normalization', () => {
  it('normalizes createVendorContractRequestSchema portalUrl', () => {
    const r = createVendorContractRequestSchema.safeParse({
      scope: 'practice',
      vendorSlug: 'vend01',
      contractType: 'hvac',
      portalUrl: 'Vendor.Example.COM/Portal',
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.portalUrl).toBe('https://vendor.example.com/Portal')
    }
  })

  it('normalizes vendorContractFormSchema portalUrl', () => {
    const r = vendorContractFormSchema.safeParse({
      scope: 'practice',
      vendorSlug: 'vend01',
      contractType: 'hvac',
      autoRenew: false,
      portalUrl: 'https://Example.COM/',
      appliesToLocationSlugs: [],
      appliesToPracticeSlugs: [],
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.portalUrl).toBe('https://example.com')
    }
  })

  it('normalizes createOpsLicenseRequestSchema portalUrl', () => {
    const r = createOpsLicenseRequestSchema.safeParse({
      scope: 'practice',
      licenseType: 'occupancy',
      licenseNumber: 'OCC-1',
      portalUrl: 'licenses.example.com/app',
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.portalUrl).toBe('https://licenses.example.com/app')
    }
  })

  it('normalizes opsLicenseFormSchema portalUrl', () => {
    const r = opsLicenseFormSchema.safeParse({
      scope: 'practice',
      licenseType: 'occupancy',
      licenseNumber: 'OCC-1',
      portalUrl: 'https://Licenses.Example.COM/',
      appliesToLocationSlugs: [],
      appliesToPracticeSlugs: [],
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.portalUrl).toBe('https://licenses.example.com')
    }
  })
})
