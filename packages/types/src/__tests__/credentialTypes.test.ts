import { describe, expect, it } from 'vitest'
import {
  CREDENTIAL_TYPES,
  CREDENTIAL_TYPE_BY_CODE,
  CREDENTIAL_TYPE_BY_KEY,
  contractCoversCredentialHost,
  isCredentialTypeKey,
  type CredentialTypeKey,
} from '../index.js'

function assertType<_T extends true>(): void {
  expect(true).toBe(true)
}

describe('CREDENTIAL_TYPES catalog (QVR-201)', () => {
  it('pins all seven stable codes and keys with other last', () => {
    expect(CREDENTIAL_TYPES.map((t) => [t.code, t.key, t.name])).toEqual([
      [1, 'vendor_portal', 'Vendor portal'],
      [2, 'payer_portal', 'Payer portal'],
      [3, 'government_tax_portal', 'Government or tax portal'],
      [4, 'utility_account', 'Utility account'],
      [5, 'software_it_login', 'Software or IT login'],
      [6, 'bank_financing', 'Bank or financing'],
      [7, 'other', 'Other'],
    ])
    expect(CREDENTIAL_TYPES.at(-1)?.key).toBe('other')
    expect(new Set(CREDENTIAL_TYPES.map((t) => t.code)).size).toBe(7)
    expect(new Set(CREDENTIAL_TYPES.map((t) => t.key)).size).toBe(7)

    for (const t of CREDENTIAL_TYPES) {
      expect(CREDENTIAL_TYPE_BY_CODE.get(t.code)?.key).toBe(t.key)
      expect(CREDENTIAL_TYPE_BY_KEY.get(t.key)?.code).toBe(t.code)
      expect(isCredentialTypeKey(t.key)).toBe(true)
    }

    expect(isCredentialTypeKey('unknown_portal')).toBe(false)
    expect(isCredentialTypeKey('1')).toBe(false)
    expect(isCredentialTypeKey('')).toBe(false)
  })

  it('keeps CredentialTypeKey closed over the catalog', () => {
    assertType<(typeof CREDENTIAL_TYPES)[number]['key'] extends CredentialTypeKey ? true : false>()
    assertType<CredentialTypeKey extends (typeof CREDENTIAL_TYPES)[number]['key'] ? true : false>()

    // @ts-expect-error unknown credential type keys are not assignable
    const unknownKey: CredentialTypeKey = 'made_up_type'
    expect(unknownKey).toBe('made_up_type')
  })
})

describe('contractCoversCredentialHost (QVR-201 AC10)', () => {
  it('allows practice host + practice contract with empty appliesTo (all locations)', () => {
    expect(
      contractCoversCredentialHost({
        hostType: 'org',
        hostLocationKey: null,
        contractScope: 'practice',
        contractLocationKey: null,
        appliesToLocationKeys: [],
      }),
    ).toBe(true)
  })

  it('allows practice host + practice contract with specific appliesTo locations', () => {
    expect(
      contractCoversCredentialHost({
        hostType: 'org',
        hostLocationKey: null,
        contractScope: 'practice',
        contractLocationKey: null,
        appliesToLocationKeys: [101, 102],
      }),
    ).toBe(true)
  })

  it('rejects practice host + location-scoped contract', () => {
    expect(
      contractCoversCredentialHost({
        hostType: 'org',
        hostLocationKey: null,
        contractScope: 'location',
        contractLocationKey: 101,
        appliesToLocationKeys: [],
      }),
    ).toBe(false)
  })

  it('allows location host (L1) + practice contract with empty appliesTo (all locations)', () => {
    expect(
      contractCoversCredentialHost({
        hostType: 'location',
        hostLocationKey: 101,
        contractScope: 'practice',
        contractLocationKey: null,
        appliesToLocationKeys: [],
      }),
    ).toBe(true)
  })

  it('allows location host (L1) + practice contract narrowed to [L1, L2]', () => {
    expect(
      contractCoversCredentialHost({
        hostType: 'location',
        hostLocationKey: 'loc-slug-1',
        contractScope: 'practice',
        contractLocationKey: null,
        appliesToLocationKeys: ['loc-slug-1', 'loc-slug-2'],
      }),
    ).toBe(true)
  })

  it('rejects location host (L1) + practice contract narrowed to [L2]', () => {
    expect(
      contractCoversCredentialHost({
        hostType: 'location',
        hostLocationKey: 'loc-slug-1',
        contractScope: 'practice',
        contractLocationKey: null,
        appliesToLocationKeys: ['loc-slug-2'],
      }),
    ).toBe(false)
  })

  it('allows location host (L1) + location-scoped contract on L1', () => {
    expect(
      contractCoversCredentialHost({
        hostType: 'location',
        hostLocationKey: 101,
        contractScope: 'location',
        contractLocationKey: 101,
        appliesToLocationKeys: [],
      }),
    ).toBe(true)
  })

  it('rejects location host (L1) + location-scoped contract on L2', () => {
    expect(
      contractCoversCredentialHost({
        hostType: 'location',
        hostLocationKey: 101,
        contractScope: 'location',
        contractLocationKey: 102,
        appliesToLocationKeys: [],
      }),
    ).toBe(false)
  })

  it('rejects network-scoped contracts for both practice and location hosts', () => {
    expect(
      contractCoversCredentialHost({
        hostType: 'org',
        hostLocationKey: null,
        contractScope: 'network',
        contractLocationKey: null,
        appliesToLocationKeys: [],
      }),
    ).toBe(false)
    expect(
      contractCoversCredentialHost({
        hostType: 'location',
        hostLocationKey: 101,
        contractScope: 'network',
        contractLocationKey: null,
        appliesToLocationKeys: [],
      }),
    ).toBe(false)
  })

  it('rejects location host when hostLocationKey is null', () => {
    expect(
      contractCoversCredentialHost({
        hostType: 'location',
        hostLocationKey: null,
        contractScope: 'practice',
        contractLocationKey: null,
        appliesToLocationKeys: [],
      }),
    ).toBe(false)
  })
})
