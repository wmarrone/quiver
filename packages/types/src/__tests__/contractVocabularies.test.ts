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
} from '../index.js'

describe('contract/license vocabularies', () => {
  it('contract types round-trip by code and key', () => {
    expect(CONTRACT_TYPES).toHaveLength(11)
    expect(CONTRACT_TYPES.map((t) => t.key)).toEqual([
      'rent',
      'mortgage',
      'insurance',
      'hvac',
      'security',
      'utilities',
      'telecom',
      'cleaning',
      'waste',
      'equipment_maintenance',
      'other',
    ])
    for (const t of CONTRACT_TYPES) {
      expect(CONTRACT_TYPE_BY_CODE.get(t.code)?.key).toBe(t.key)
      expect(CONTRACT_TYPE_BY_KEY.get(t.key)?.code).toBe(t.code)
      expect(isContractTypeKey(t.key)).toBe(true)
    }
    expect(isContractTypeKey('oem')).toBe(false)
  })

  it('insurance types round-trip by code and key', () => {
    expect(INSURANCE_TYPES).toHaveLength(7)
    for (const t of INSURANCE_TYPES) {
      expect(INSURANCE_TYPE_BY_CODE.get(t.code)?.key).toBe(t.key)
      expect(INSURANCE_TYPE_BY_KEY.get(t.key)?.code).toBe(t.code)
      expect(isInsuranceTypeKey(t.key)).toBe(true)
    }
    expect(isInsuranceTypeKey('rent')).toBe(false)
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

  it('license types round-trip by code and key', () => {
    expect(LICENSE_TYPES).toHaveLength(10)
    for (const t of LICENSE_TYPES) {
      expect(LICENSE_TYPE_BY_CODE.get(t.code)?.key).toBe(t.key)
      expect(LICENSE_TYPE_BY_KEY.get(t.key)?.code).toBe(t.code)
      expect(isLicenseTypeKey(t.key)).toBe(true)
    }
    expect(isLicenseTypeKey('rent')).toBe(false)
  })

  it('license statuses are active/pending_renewal/expired', () => {
    expect(LICENSE_STATUSES.map((t) => t.key)).toEqual(['active', 'pending_renewal', 'expired'])
    expect(LICENSE_STATUS_BY_CODE.get(2)?.key).toBe('pending_renewal')
    expect(LICENSE_STATUS_BY_KEY.get('expired')?.code).toBe(3)
    expect(isLicenseStatusKey('pending_renewal')).toBe(true)
    expect(isLicenseStatusKey('pending')).toBe(false)
  })
})
