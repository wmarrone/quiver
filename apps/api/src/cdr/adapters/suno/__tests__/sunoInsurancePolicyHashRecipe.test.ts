import { describe, expect, it } from 'vitest'
import {
  buildSunoInsurancePolicyV1HashInput,
  hashSunoInsurancePolicyV1Payload,
  SUNO_INSURANCE_POLICY_V1_HASH_VERSION,
} from '../sunoInsurancePolicyHashRecipe'

function basePolicy() {
  return {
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
      payer_street_address_1: '123 Carrier Way',
      payer_city: 'Indianapolis',
      payer_state: 'IN',
      phone: '8006762583',
      fax_phone: '8001112222',
      email: 'noreply@anthem.example',
      verified: true,
      is_active: true,
      billing_npi_source: 'GROUP',
    },
    effective_date: '2023-01-04',
    expiration_date: null,
    verified: null,
    insurance_card_front: 'https://s3.example.com/front.png?signed=abc',
    insurance_card_back: 'https://s3.example.com/back.png?signed=xyz',
    patient: { id: 440814, first_name: 'Justin' },
    updated_at: '2026-04-01T12:00:00.000Z',
  }
}

describe('hashSunoInsurancePolicyV1Payload', () => {
  it('reports the expected hash version', () => {
    const { hashVersion } = hashSunoInsurancePolicyV1Payload(basePolicy())
    expect(hashVersion).toBe(SUNO_INSURANCE_POLICY_V1_HASH_VERSION)
  })

  it('returns stable hex when only excluded fields differ', () => {
    const a = basePolicy()
    const b = {
      ...basePolicy(),
      insurance_card_front: 'https://s3.example.com/front.png?signed=DIFFERENT',
      insurance_card_back: 'https://s3.example.com/back.png?signed=DIFFERENT',
      patient: { id: 440814, first_name: 'JUSTIN-CHANGED' },
      updated_at: '2099-12-31T00:00:00.000Z',
    }
    expect(hashSunoInsurancePolicyV1Payload(a).hex).toBe(hashSunoInsurancePolicyV1Payload(b).hex)
  })

  it('returns stable hex when noisy insurer detail fields differ but pruned subset matches', () => {
    const a = basePolicy()
    const b = {
      ...basePolicy(),
      insurer: {
        ...basePolicy().insurer,
        payer_street_address_1: '456 Other Address',
        phone: '5555550000',
        fax_phone: '5555551111',
        email: 'other@example.com',
        is_active: false,
        billing_npi_source: 'INDIVIDUAL',
      },
    }
    expect(hashSunoInsurancePolicyV1Payload(a).hex).toBe(hashSunoInsurancePolicyV1Payload(b).hex)
  })

  it('changes when a hashed field changes (member_id)', () => {
    const a = basePolicy()
    const b = { ...basePolicy(), policyholder_member_id: 'DIFFERENT' }
    expect(hashSunoInsurancePolicyV1Payload(a).hex).not.toBe(
      hashSunoInsurancePolicyV1Payload(b).hex,
    )
  })

  it('changes when pruned insurer subset changes (payer_id)', () => {
    const a = basePolicy()
    const b = {
      ...basePolicy(),
      insurer: { ...basePolicy().insurer, payer_id: 'OTHER' },
    }
    expect(hashSunoInsurancePolicyV1Payload(a).hex).not.toBe(
      hashSunoInsurancePolicyV1Payload(b).hex,
    )
  })
})

describe('buildSunoInsurancePolicyV1HashInput', () => {
  it('returns null for non-objects', () => {
    expect(buildSunoInsurancePolicyV1HashInput(null)).toBeNull()
    expect(buildSunoInsurancePolicyV1HashInput('string')).toBeNull()
    expect(buildSunoInsurancePolicyV1HashInput(42)).toBeNull()
  })

  it('omits embedded patient and card image URLs from hash input', () => {
    const input = buildSunoInsurancePolicyV1HashInput(basePolicy())
    expect(input).not.toBeNull()
    expect(input!).not.toHaveProperty('patient')
    expect(input!).not.toHaveProperty('insurance_card_front')
    expect(input!).not.toHaveProperty('insurance_card_back')
    expect(input!).not.toHaveProperty('updated_at')
  })

  it('prunes insurer to {id, name, payer_id} only', () => {
    const input = buildSunoInsurancePolicyV1HashInput(basePolicy())
    const insurer = input?.insurer as Record<string, unknown>
    expect(Object.keys(insurer).sort()).toEqual(['id', 'name', 'payer_id'])
  })

  it('trims whitespace on string scalars', () => {
    const input = buildSunoInsurancePolicyV1HashInput({
      ...basePolicy(),
      plan_name: '  Blue Access HSA  ',
    })
    expect(input?.plan_name).toBe('Blue Access HSA')
  })
})
