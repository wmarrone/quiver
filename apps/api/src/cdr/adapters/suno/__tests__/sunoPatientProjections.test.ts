import { describe, expect, it } from 'vitest'
import {
  mergeCdrPatientFromSunoApiOverlay,
  projectCdrPatientFromSunoV1,
  projectManagedCarePolicyFromSunoApi,
} from '../sunoPatientProjections'

describe('projectCdrPatientFromSunoV1', () => {
  it('maps core demographics and skips emergency fields', () => {
    const row = {
      id: 440824,
      practice: { id: 1333, name: 'Hub Hearing', timezone: 'us/central' },
      first_name: 'Aaron',
      last_name: 'Burden',
      birthdate: '1970-12-04',
      sex: 'M',
      gender: '',
      phone: '4233039242',
      email: 'aaron@example.com',
      street_address_1: '278 Dart',
      city: 'Springfield',
      state: 'MO',
      country: 'United States of America',
      zip_code: '65804',
      preferred_provider: 9130,
      preferred_clinic: { id: 2358, name: 'Springfield' },
      is_active: true,
    }
    const p = projectCdrPatientFromSunoV1(row)
    expect(p.ehrId).toBe('440824')
    expect(p.givenName).toBe('Aaron')
    expect(p.familyName).toBe('Burden')
    expect(p.preferredClinicEhrId).toBe('2358')
    expect(p.preferredProviderEhrId).toBe('9130')
    expect(p.deactivatedAt).toBeNull()
    expect(p.ehrUpdatedAt).toBeUndefined()
  })

  it('maps ehr_updated_at from updated_at when present', () => {
    const row = {
      id: 1,
      first_name: 'Jane',
      last_name: 'Doe',
      updated_at: '2026-03-15T10:00:00.000Z',
    }
    const p = projectCdrPatientFromSunoV1(row)
    expect(p.ehrUpdatedAt?.toISOString()).toBe('2026-03-15T10:00:00.000Z')
  })
})

describe('mergeCdrPatientFromSunoApiOverlay', () => {
  it('maps referral, comms, and physicians', () => {
    const row = {
      preferred_communication_method: 1,
      do_not_email: false,
      do_not_message: true,
      crm_segment: 3,
      unread_inbound_message_count: 4,
      referral_source: { id: 22268, name: 'Hear.com' },
      sub_referral_source: null,
      primary_care_physician: { full_name: 'Dr Pat Lee' },
      referring_physician: null,
    }
    const p = mergeCdrPatientFromSunoApiOverlay(row)
    expect(p.preferredCommunicationMethod).toBe(1)
    expect(p.doNotEmail).toBe(false)
    expect(p.doNotMessage).toBe(true)
    expect(p.crmSegment).toBe(3)
    expect(p.unreadInboundMessageCount).toBe(4)
    expect(p.ehrUpdatedAt).toBeUndefined()
    expect(p.referralSourceEhrId).toBe('22268')
    expect(p.referralSourceName).toBe('Hear.com')
    expect(p.primaryCarePhysicianName).toBe('Dr Pat Lee')
  })

  it('maps ehr_updated_at from overlay updated_at', () => {
    const p = mergeCdrPatientFromSunoApiOverlay({
      updated_at: '2026-01-02T12:00:00.000Z',
    })
    expect(p.ehrUpdatedAt?.toISOString()).toBe('2026-01-02T12:00:00.000Z')
  })
})

describe('projectManagedCarePolicyFromSunoApi', () => {
  it('maps managed care plan to policy fields', () => {
    const row = {
      managed_care_plan: {
        id: 4033,
        name: 'Advantage',
        notes: 'note a',
        managed_care_provider: { name: 'Hear.com' },
      },
    }
    const pol = projectManagedCarePolicyFromSunoApi(row)
    expect(pol.ehrId).toBe('4033')
    expect(pol.planName).toBe('Advantage')
    expect(pol.planNotes).toBe('note a')
    expect(pol.carrierName).toBe('Hear.com')
  })
})
