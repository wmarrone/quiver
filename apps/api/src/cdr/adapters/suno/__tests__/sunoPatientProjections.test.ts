import { describe, expect, it } from 'vitest'
import {
  COMMUNICATION_METHOD_BY_KEY,
  CRM_SEGMENT_BY_KEY,
  MARITAL_STATUS_BY_KEY,
  PAYER_TYPE_BY_KEY,
  PERSON_TITLE_BY_KEY,
  PHONE_TYPE_BY_KEY,
  POLICY_RANK_BY_KEY,
  POLICY_TYPE_BY_KEY,
  POLICYHOLDER_RELATIONSHIP_BY_KEY,
} from '@quiver/types'
import {
  mergeCdrPatientFromSunoApiOverlay,
  extractSunoPolicyPatientEhrId,
  projectCdrPatientFromSunoV1,
  projectCdrPatientPolicyFromSunoInsuranceV1,
  projectManagedCarePolicyFromSunoApi,
} from '../sunoPatientProjections'

const PHONE_MOBILE = PHONE_TYPE_BY_KEY.get('mobile')!.code
const PHONE_LANDLINE = PHONE_TYPE_BY_KEY.get('landline')!.code
const TITLE_MR = PERSON_TITLE_BY_KEY.get('mr')!.code
const MARITAL_OTHER = MARITAL_STATUS_BY_KEY.get('other')!.code
const COMM_TEXT_SMS = COMMUNICATION_METHOD_BY_KEY.get('text_sms')!.code
const CRM_HA_USER = CRM_SEGMENT_BY_KEY.get('ha_user')!.code
const POLICY_RANK_PRIMARY = POLICY_RANK_BY_KEY.get('primary')!.code
const POLICY_TYPE_PPO = POLICY_TYPE_BY_KEY.get('ppo')!.code
const PAYER_MEDICARE = PAYER_TYPE_BY_KEY.get('medicare')!.code
const PAYER_OTHER = PAYER_TYPE_BY_KEY.get('other')!.code
const RELATIONSHIP_SELF = POLICYHOLDER_RELATIONSHIP_BY_KEY.get('self')!.code
const RELATIONSHIP_SPOUSE = POLICYHOLDER_RELATIONSHIP_BY_KEY.get('spouse')!.code
const RELATIONSHIP_CHILD = POLICYHOLDER_RELATIONSHIP_BY_KEY.get('child')!.code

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
    expect('deactivatedAt' in p).toBe(false)
    expect(p.ehrUpdatedAt).toBeUndefined()
    expect(p.title).toBeNull()
    expect(p.maritalStatus).toBeNull()
    expect(p.phoneType).toBeNull()
    expect(p.secondaryPhone).toBeNull()
    expect(p.secondaryPhoneType).toBeNull()
  })

  it('translates Suno code sets to Quiver codes', () => {
    const row = {
      id: 1438710,
      first_name: 'Kent',
      last_name: 'Caplinger',
      title: 2,
      phone: '4178602204',
      phone_type: 1,
      secondary_phone: '4170000000',
      secondary_phone_type: 2,
      marital_status: 99,
    }
    const p = projectCdrPatientFromSunoV1(row)
    expect(p.title).toBe(TITLE_MR)
    expect(p.phoneType).toBe(PHONE_MOBILE)
    expect(p.secondaryPhone).toBe('4170000000')
    expect(p.secondaryPhoneType).toBe(PHONE_LANDLINE)
    expect(p.maritalStatus).toBe(MARITAL_OTHER)
  })

  it('leaves unknown Suno codes as null', () => {
    const row = {
      id: 1,
      first_name: 'Jane',
      last_name: 'Doe',
      title: 99,
      phone_type: 9,
      marital_status: 'married',
    }
    const p = projectCdrPatientFromSunoV1(row)
    expect(p.title).toBeNull()
    expect(p.phoneType).toBeNull()
    expect(p.maritalStatus).toBeNull()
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

  it('maps ehr_created_at from created_at when present', () => {
    const row = {
      id: 1,
      first_name: 'Jane',
      last_name: 'Doe',
      created_at: '2024-07-25T13:42:39.304Z',
      updated_at: '2026-03-15T10:00:00.000Z',
    }
    const p = projectCdrPatientFromSunoV1(row)
    expect(p.ehrCreatedAt?.toISOString()).toBe('2024-07-25T13:42:39.304Z')
    expect(p.ehrUpdatedAt?.toISOString()).toBe('2026-03-15T10:00:00.000Z')
  })
})

describe('mergeCdrPatientFromSunoApiOverlay', () => {
  it('translates Suno comms / segment ids into Quiver codes', () => {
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
    expect(p.preferredCommunicationMethod).toBe(COMM_TEXT_SMS)
    expect(p.doNotEmail).toBe(false)
    expect(p.doNotMessage).toBe(true)
    expect(p.crmSegment).toBe(CRM_HA_USER)
    expect(p.unreadInboundMessageCount).toBe(4)
    expect(p.ehrUpdatedAt).toBeUndefined()
    expect(p.referralSourceEhrId).toBe('22268')
    expect(p.referralSourceName).toBe('Hear.com')
    expect(p.primaryCarePhysicianName).toBe('Dr Pat Lee')
  })

  it('returns null when Suno code is unrecognized', () => {
    const p = mergeCdrPatientFromSunoApiOverlay({
      preferred_communication_method: 'voice_call',
      crm_segment: 99,
    })
    expect(p.preferredCommunicationMethod).toBeNull()
    expect(p.crmSegment).toBeNull()
  })

  it('maps ehr_updated_at from overlay updated_at', () => {
    const p = mergeCdrPatientFromSunoApiOverlay({
      updated_at: '2026-01-02T12:00:00.000Z',
    })
    expect(p.ehrUpdatedAt?.toISOString()).toBe('2026-01-02T12:00:00.000Z')
  })
})

describe('extractSunoPolicyPatientEhrId', () => {
  it('reads patient.id from embedded object', () => {
    expect(extractSunoPolicyPatientEhrId({ patient: { id: 42 } })).toBe('42')
  })

  it('reads patient_id', () => {
    expect(extractSunoPolicyPatientEhrId({ patient_id: 99 })).toBe('99')
  })

  it('reads bare numeric patient', () => {
    expect(extractSunoPolicyPatientEhrId({ patient: 12345 })).toBe('12345')
  })

  it('reads patient from Suno URL', () => {
    expect(
      extractSunoPolicyPatientEhrId({
        patient: 'https://prod.suno.tech/v1/patients/777/',
      }),
    ).toBe('777')
  })

  it('projects embedded patient on policy payloads', () => {
    const p = projectCdrPatientFromSunoV1({
      id: 421995,
      first_name: 'Holly',
      last_name: 'Jones',
      full_name: 'Holly Jones',
      birthdate: '1991-11-26',
      is_active: true,
      preferred_provider: 9130,
      preferred_clinic: { id: 2358 },
      updated_at: '2024-07-25T13:42:39.304164Z',
    })
    expect(p.ehrId).toBe('421995')
    expect(p.givenName).toBe('Holly')
    expect(p.preferredProviderEhrId).toBe('9130')
    expect(p.preferredClinicEhrId).toBe('2358')
  })
})

describe('projectCdrPatientPolicyFromSunoInsuranceV1', () => {
  it('maps core insurance policy fields and money strings to cents', () => {
    const row = {
      id: 197535,
      policyholder_member_id: 'EQS424A79853',
      plan_name: 'Blue Access HSA',
      is_active: true,
      type: 1,
      policy_type: 2,
      hearing_benefit: '0.00',
      deductible: '0.00',
      copay: '0.00',
      has_hearing_aid: false,
      policyholder_relationship: 0,
      policyholder_group_number: 'L04372M005',
      notes: 'OON Benefit',
      coverage_type: 99,
      insurer: {
        id: 2825,
        name: 'Anthem BCBS',
        payer_id: 'SB950',
      },
      effective_date: '2023-01-04',
      expiration_date: null,
      verified: null,
    }
    const pol = projectCdrPatientPolicyFromSunoInsuranceV1(row)
    expect(pol.ehrId).toBe('197535')
    expect(pol.memberId).toBe('EQS424A79853')
    expect(pol.planName).toBe('Blue Access HSA')
    expect(pol.planNotes).toBe('OON Benefit')
    expect(pol.groupNumber).toBe('L04372M005')
    expect(pol.effectiveDate).toBe('2023-01-04')
    expect(pol.expirationDate).toBeNull()
    expect(pol.hearingBenefitAmountCents).toBe('0')
    expect(pol.deductibleAmountCents).toBe('0')
    expect(pol.copayAmountCents).toBe('0')
    expect(pol.hasHearingAidBenefit).toBe(false)
    expect(pol.carrierName).toBe('Anthem BCBS')
    expect(pol.payerId).toBe('SB950')
    expect(pol.ehrCarrierId).toBe('2825')
    expect(pol.policyRank).toBe(POLICY_RANK_PRIMARY)
    expect(pol.policyType).toBe(POLICY_TYPE_PPO)
    expect(pol.payerType).toBe(PAYER_OTHER)
    expect(pol.policyholderRelationship).toBe(RELATIONSHIP_SELF)
    expect(pol.deactivatedAt).toBeNull()
    expect(pol.verifiedAt).toBeNull()
  })

  it('sets deactivated_at when is_active is false', () => {
    const before = Date.now()
    const pol = projectCdrPatientPolicyFromSunoInsuranceV1({
      id: 1,
      plan_name: 'Test',
      is_active: false,
    })
    const after = Date.now()
    expect(pol.deactivatedAt).toBeInstanceOf(Date)
    expect((pol.deactivatedAt as Date).getTime()).toBeGreaterThanOrEqual(before)
    expect((pol.deactivatedAt as Date).getTime()).toBeLessThanOrEqual(after)
  })

  it('leaves deactivated_at undefined when is_active is omitted', () => {
    const pol = projectCdrPatientPolicyFromSunoInsuranceV1({ id: 1, plan_name: 'Test' })
    expect(pol.deactivatedAt).toBeUndefined()
  })

  it('clears verified_at when verified is false', () => {
    const pol = projectCdrPatientPolicyFromSunoInsuranceV1({
      id: 1,
      plan_name: 'Test',
      verified: false,
      updated_at: '2026-03-15T10:00:00.000Z',
    })
    expect(pol.verifiedAt).toBeNull()
    expect(pol.ehrUpdatedAt?.toISOString()).toBe('2026-03-15T10:00:00.000Z')
  })

  it('leaves verified_at undefined when verified is missing', () => {
    const pol = projectCdrPatientPolicyFromSunoInsuranceV1({
      id: 1,
      plan_name: 'Test',
    })
    expect(pol.verifiedAt).toBeUndefined()
  })

  it('translates Suno policy code sets to Quiver codes', () => {
    const pol = projectCdrPatientPolicyFromSunoInsuranceV1({
      id: 1,
      plan_name: 'Test',
      type: 1,
      policy_type: 2,
      policyholder_relationship: 1,
      coverage_type: 1,
    })
    expect(pol.policyRank).toBe(POLICY_RANK_PRIMARY)
    expect(pol.policyType).toBe(POLICY_TYPE_PPO)
    expect(pol.policyholderRelationship).toBe(RELATIONSHIP_SPOUSE)
    expect(pol.payerType).toBe(PAYER_MEDICARE)
  })

  it('maps policyholder child relationship', () => {
    const pol = projectCdrPatientPolicyFromSunoInsuranceV1({
      id: 1,
      plan_name: 'Test',
      policyholder_relationship: 4,
      coverage_type: 99,
    })
    expect(pol.policyholderRelationship).toBe(RELATIONSHIP_CHILD)
    expect(pol.payerType).toBe(PAYER_OTHER)
  })

  it('leaves unknown Suno codes as null', () => {
    const pol = projectCdrPatientPolicyFromSunoInsuranceV1({
      id: 1,
      plan_name: 'Test',
      type: 50,
      policy_type: 99,
      policyholder_relationship: 88,
      coverage_type: 55,
    })
    expect(pol.policyRank).toBeNull()
    expect(pol.policyType).toBeNull()
    expect(pol.policyholderRelationship).toBeNull()
    expect(pol.payerType).toBeNull()
  })

  it('maps verified and ehr_updated_at when present', () => {
    const pol = projectCdrPatientPolicyFromSunoInsuranceV1({
      id: 1,
      plan_name: 'Test',
      verified: true,
      updated_at: '2026-03-15T10:00:00.000Z',
    })
    expect(pol.ehrUpdatedAt?.toISOString()).toBe('2026-03-15T10:00:00.000Z')
    expect(pol.verifiedAt?.toISOString()).toBe('2026-03-15T10:00:00.000Z')
  })

  it('sets verified_at to now when verified without updated_at', () => {
    const before = Date.now()
    const pol = projectCdrPatientPolicyFromSunoInsuranceV1({
      id: 1,
      plan_name: 'Test',
      verified: true,
    })
    const after = Date.now()
    expect(pol.verifiedAt).toBeInstanceOf(Date)
    expect(pol.verifiedAt!.getTime()).toBeGreaterThanOrEqual(before)
    expect(pol.verifiedAt!.getTime()).toBeLessThanOrEqual(after)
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
