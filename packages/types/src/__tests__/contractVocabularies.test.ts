import { describe, expect, it } from 'vitest'
import {
  BILLING_FREQUENCIES,
  BILLING_FREQUENCY_BY_CODE,
  BILLING_FREQUENCY_BY_KEY,
  CONTRACT_STATUSES,
  CONTRACT_STATUS_BY_CODE,
  CONTRACT_STATUS_BY_KEY,
  CONTRACT_TYPES,
  CONTRACT_TYPE_BY_CODE,
  CONTRACT_TYPE_BY_KEY,
  INSURANCE_TYPES,
  INSURANCE_TYPE_BY_CODE,
  INSURANCE_TYPE_BY_KEY,
  LICENSE_STATUSES,
  LICENSE_STATUS_BY_CODE,
  LICENSE_STATUS_BY_KEY,
  LICENSE_TYPES,
  LICENSE_TYPE_BY_CODE,
  LICENSE_TYPE_BY_KEY,
  OPS_SCOPES,
  OPS_SCOPE_BY_CODE,
  OPS_SCOPE_BY_KEY,
  isBillingFrequencyKey,
  isContractStatusKey,
  isContractTypeKey,
  isInsuranceTypeKey,
  isLicenseStatusKey,
  isLicenseTypeKey,
  isOpsScopeKey,
  type ContractTypeKey,
  type InsuranceTypeKey,
  type LicenseTypeKey,
} from '../index.js'

function assertType<_T extends true>(): void {
  expect(true).toBe(true)
}

function expectCatalog(
  rows: readonly { code: number; key: string; name: string }[],
  table: readonly (readonly [number, string])[],
  names: Readonly<Record<string, string>>,
): void {
  expect(rows.map((t) => [t.code, t.key])).toEqual(table.map((row) => [...row]))
  expect(rows.at(-1)?.key).toBe('other')
  expect(rows.at(-1)?.name).toBe('Other')
  expect(new Set(rows.map((t) => t.code)).size).toBe(rows.length)
  expect(new Set(rows.map((t) => t.key)).size).toBe(rows.length)
  for (const [key, name] of Object.entries(names)) {
    expect(rows.find((t) => t.key === key)?.name).toBe(name)
  }
}

describe('contract/license vocabularies', () => {
  it('pins every contract code and key, with new types before Other', () => {
    expectCatalog(
      CONTRACT_TYPES,
      [
        [1, 'rent'],
        [2, 'mortgage'],
        [3, 'insurance'],
        [4, 'hvac'],
        [5, 'security'],
        [6, 'utilities'],
        [7, 'telecom'],
        [8, 'cleaning'],
        [9, 'waste'],
        [10, 'equipment_maintenance'],
        [12, 'payer_agreement'],
        [13, 'marketing'],
        [14, 'practice_software'],
        [15, 'it_services'],
        [16, 'referral_partnership'],
        [17, 'equipment_rental'],
        [18, 'peo'],
        [19, 'debt_financing'],
        [20, 'oem_supply'],
        [11, 'other'],
      ],
      {
        payer_agreement: 'Payer agreement',
        marketing: 'Marketing / advertising',
        practice_software: 'Practice software',
        it_services: 'IT services',
        referral_partnership: 'Referral partnership',
        equipment_rental: 'Equipment rental',
        peo: 'PEO (professional employer organization)',
        debt_financing: 'Debt / financing',
        oem_supply: 'OEM supply / purchase commitment',
      },
    )
    expect(CONTRACT_TYPE_BY_KEY.get('mortgage')?.code).toBe(2)
    expect(CONTRACT_TYPE_BY_KEY.get('debt_financing')?.description).toMatch(/Mortgage/)
    expect(CONTRACT_TYPE_BY_KEY.get('equipment_maintenance')?.code).toBe(10)
    expect(CONTRACT_TYPE_BY_KEY.get('equipment_rental')?.code).toBe(17)
    for (const t of CONTRACT_TYPES) {
      expect(CONTRACT_TYPE_BY_CODE.get(t.code)?.key).toBe(t.key)
      expect(CONTRACT_TYPE_BY_KEY.get(t.key)?.code).toBe(t.code)
      expect(isContractTypeKey(t.key)).toBe(true)
    }
    expect(isContractTypeKey('oem')).toBe(false)
    expect(isContractTypeKey('12')).toBe(false)
  })

  it('pins every insurance code and key, with D&O before Other', () => {
    expectCatalog(
      INSURANCE_TYPES,
      [
        [1, 'general_liability'],
        [2, 'property'],
        [3, 'workers_comp'],
        [4, 'professional_liability'],
        [5, 'business_interruption'],
        [6, 'cyber'],
        [8, 'directors_officers'],
        [7, 'other'],
      ],
      {
        professional_liability: 'Professional liability / malpractice',
        directors_officers: 'Directors & officers (D&O)',
      },
    )
    expect(INSURANCE_TYPE_BY_KEY.get('professional_liability')?.description).toBe(
      'Professional / malpractice liability insurance.',
    )
    for (const t of INSURANCE_TYPES) {
      expect(INSURANCE_TYPE_BY_CODE.get(t.code)?.key).toBe(t.key)
      expect(INSURANCE_TYPE_BY_KEY.get(t.key)?.code).toBe(t.code)
      expect(isInsuranceTypeKey(t.key)).toBe(true)
    }
    expect(isInsuranceTypeKey('rent')).toBe(false)
    expect(isInsuranceTypeKey('19')).toBe(false)
  })

  it('billing frequencies are monthly/quarterly/annual/one_time', () => {
    expect(BILLING_FREQUENCIES.map((t) => t.key)).toEqual([
      'monthly',
      'quarterly',
      'annual',
      'one_time',
    ])
    expect(BILLING_FREQUENCY_BY_CODE.get(1)?.key).toBe('monthly')
    expect(BILLING_FREQUENCY_BY_KEY.get('one_time')?.code).toBe(4)
    expect(isBillingFrequencyKey('annual')).toBe(true)
    expect(isBillingFrequencyKey('weekly')).toBe(false)
  })

  it('contract statuses are active/pending/expired', () => {
    expect(CONTRACT_STATUSES.map((t) => t.key)).toEqual(['active', 'pending', 'expired'])
    expect(CONTRACT_STATUS_BY_CODE.get(2)?.key).toBe('pending')
    expect(CONTRACT_STATUS_BY_KEY.get('expired')?.code).toBe(3)
    expect(isContractStatusKey('active')).toBe(true)
    expect(isContractStatusKey('pending_renewal')).toBe(false)
  })

  it('ops scopes are location, practice, and network', () => {
    expect(OPS_SCOPES.map((t) => t.key)).toEqual(['location', 'practice', 'network'])
    expect(OPS_SCOPE_BY_CODE.get(1)?.key).toBe('location')
    expect(OPS_SCOPE_BY_KEY.get('practice')?.code).toBe(2)
    expect(OPS_SCOPE_BY_KEY.get('network')?.code).toBe(3)
    expect(isOpsScopeKey('location')).toBe(true)
    expect(isOpsScopeKey('network')).toBe(true)
  })

  it('pins every license code and key, with new types before Other', () => {
    expectCatalog(
      LICENSE_TYPES,
      [
        [1, 'business_operating'],
        [2, 'sales_tax'],
        [3, 'facility'],
        [4, 'dispensing_business'],
        [5, 'dba'],
        [6, 'state_entity'],
        [7, 'foreign_entity'],
        [8, 'occupancy'],
        [9, 'sign_permit'],
        [11, 'consumer_credit'],
        [12, 'alarm_permit'],
        [10, 'other'],
      ],
      {
        consumer_credit: 'Consumer credit',
        alarm_permit: 'Alarm permit',
      },
    )
    for (const t of LICENSE_TYPES) {
      expect(LICENSE_TYPE_BY_CODE.get(t.code)?.key).toBe(t.key)
      expect(LICENSE_TYPE_BY_KEY.get(t.key)?.code).toBe(t.code)
      expect(isLicenseTypeKey(t.key)).toBe(true)
    }
    expect(isLicenseTypeKey('rent')).toBe(false)
    expect(isLicenseTypeKey('20')).toBe(false)
  })

  it('keeps the three type-key unions closed over their catalogs', () => {
    assertType<(typeof CONTRACT_TYPES)[number]['key'] extends ContractTypeKey ? true : false>()
    assertType<ContractTypeKey extends (typeof CONTRACT_TYPES)[number]['key'] ? true : false>()
    assertType<(typeof INSURANCE_TYPES)[number]['key'] extends InsuranceTypeKey ? true : false>()
    assertType<InsuranceTypeKey extends (typeof INSURANCE_TYPES)[number]['key'] ? true : false>()
    assertType<(typeof LICENSE_TYPES)[number]['key'] extends LicenseTypeKey ? true : false>()
    assertType<LicenseTypeKey extends (typeof LICENSE_TYPES)[number]['key'] ? true : false>()

    // @ts-expect-error unknown contract keys are not assignable
    const unknownContract: ContractTypeKey = 'not_a_contract_type'
    // @ts-expect-error unknown insurance keys are not assignable
    const unknownInsurance: InsuranceTypeKey = 'rent'
    // @ts-expect-error unknown license keys are not assignable
    const unknownLicense: LicenseTypeKey = 'payer_agreement'
    expect(unknownContract).toBe('not_a_contract_type')
    expect(unknownInsurance).toBe('rent')
    expect(unknownLicense).toBe('payer_agreement')
  })

  it('license statuses are active/pending_renewal/expired', () => {
    expect(LICENSE_STATUSES.map((t) => t.key)).toEqual(['active', 'pending_renewal', 'expired'])
    expect(LICENSE_STATUS_BY_CODE.get(2)?.key).toBe('pending_renewal')
    expect(LICENSE_STATUS_BY_KEY.get('expired')?.code).toBe(3)
    expect(isLicenseStatusKey('pending_renewal')).toBe(true)
    expect(isLicenseStatusKey('pending')).toBe(false)
  })
})
