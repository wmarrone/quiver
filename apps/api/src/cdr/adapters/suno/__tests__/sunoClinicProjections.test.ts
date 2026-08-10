import { describe, expect, it } from 'vitest'
import { projectLocationFromSunoClinicV1 } from '../sunoClinicProjections'

describe('projectLocationFromSunoClinicV1', () => {
  it('maps Suno clinic fields onto location + EHR link projection', () => {
    const loc = projectLocationFromSunoClinicV1({
      id: 2358,
      name: 'Springfield',
      display_name: 'Hub Hearing',
      street_address_1: '2731 E Battlefield Rd',
      city: 'Springfield',
      state: 'MO',
      zip_code: '65804',
      country: 'United States of America',
      phone: '4173973200',
      phone_type: 1,
      is_active: true,
      updated_at: '2024-01-01T00:00:00.000Z',
    })
    expect(loc.ehrId).toBe('2358')
    expect(loc.ehrName).toBe('Hub Hearing')
    expect(loc.name).toBe('Hub Hearing')
    expect(loc.addressLine1).toBe('2731 E Battlefield Rd')
    expect(loc.city).toBe('Springfield')
    expect(loc.state).toBe('MO')
    expect(loc.postalCode).toBe('65804')
    expect(loc.country).toBe('US')
    expect(loc.phone).toBe('+14173973200')
    expect(loc.phoneExt).toBeNull()
    expect(loc.phoneType).toBe(1)
    expect(loc.ehrDeactivatedAt).toBeNull()
    expect(loc.ehrUpdatedAt).toBeInstanceOf(Date)
  })

  it('sets ehrDeactivatedAt when inactive', () => {
    const loc = projectLocationFromSunoClinicV1({
      id: 1,
      is_active: false,
      updated_at: '2024-06-01T12:00:00.000Z',
    })
    expect(loc.ehrDeactivatedAt).toBeInstanceOf(Date)
  })

  it('omits ehrDeactivatedAt when is_active is absent', () => {
    const loc = projectLocationFromSunoClinicV1({ id: 1 })
    expect(loc).not.toHaveProperty('ehrDeactivatedAt')
  })

  it('defaults country to US even when Suno omits it', () => {
    const loc = projectLocationFromSunoClinicV1({ id: 1 })
    expect(loc.country).toBe('US')
  })

  it('drops unparseable phone/state/postal/email to null', () => {
    const loc = projectLocationFromSunoClinicV1({
      id: 2,
      state: 'NotAState',
      zip_code: '123',
      phone: '123',
      email: 'not-an-email',
    })
    expect(loc.state).toBeNull()
    expect(loc.postalCode).toBeNull()
    expect(loc.phone).toBeNull()
    expect(loc.phoneExt).toBeNull()
    expect(loc.email).toBeNull()
  })

  it('extracts phone extension into phoneExt', () => {
    const loc = projectLocationFromSunoClinicV1({
      id: 3,
      phone: '417-397-3200 x55',
    })
    expect(loc.phone).toBe('+14173973200')
    expect(loc.phoneExt).toBe('55')
  })

  it('lowercases and validates clinic email', () => {
    const loc = projectLocationFromSunoClinicV1({
      id: 4,
      email: 'Desk@Clinic.Example',
    })
    expect(loc.email).toBe('desk@clinic.example')
  })
})
