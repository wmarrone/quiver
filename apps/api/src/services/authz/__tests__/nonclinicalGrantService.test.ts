import { describe, expect, it } from 'vitest'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import {
  grantWriteAllowed,
  subjectIsReadOnlyForCaller,
  subjectIsVisibleToCaller,
} from '../nonclinicalGrantService'

const waterloo = testPrincipal({
  userId: 1,
  orgId: 10,
  isAdmin: true,
  nonclinicalScope: {
    kind: 'units',
    operatingUnitIds: [1],
    operatingUnitSlugs: ['waterloo'],
    locationIds: [101],
  },
})

const practiceWide = testPrincipal({
  userId: 2,
  orgId: 10,
  isAdmin: true,
  nonclinicalScope: { kind: 'unrestricted' },
})

describe('grantWriteAllowed', () => {
  it('unit-scoped admin cannot grant practice-wide or a foreign unit', () => {
    expect(
      grantWriteAllowed(waterloo, { nonclinicalScope: 'practice', operatingUnitSlugs: [] }, true),
    ).toEqual({ ok: false, message: 'You cannot grant practice-wide non-clinical access' })
    expect(
      grantWriteAllowed(
        waterloo,
        { nonclinicalScope: 'units', operatingUnitSlugs: ['audhq'] },
        true,
      ),
    ).toEqual({ ok: false, message: 'You can only grant operating units you hold' })
    expect(
      grantWriteAllowed(
        waterloo,
        { nonclinicalScope: 'units', operatingUnitSlugs: ['waterloo'] },
        true,
      ),
    ).toEqual({ ok: true })
  })

  it('practice-wide admin may grant any value', () => {
    expect(
      grantWriteAllowed(practiceWide, { nonclinicalScope: 'practice', operatingUnitSlugs: [] }, true),
    ).toEqual({ ok: true })
    expect(
      grantWriteAllowed(
        practiceWide,
        { nonclinicalScope: 'units', operatingUnitSlugs: ['audhq'] },
        true,
      ),
    ).toEqual({ ok: true })
  })
})

describe('subject visibility', () => {
  it('hides disjoint units, shows intersecting and none, read-only for practice-wide', () => {
    expect(
      subjectIsVisibleToCaller(waterloo, {
        nonclinicalScope: 'units',
        operatingUnitSlugs: ['audhq'],
      }),
    ).toBe(false)
    expect(
      subjectIsVisibleToCaller(waterloo, {
        nonclinicalScope: 'units',
        operatingUnitSlugs: ['waterloo'],
      }),
    ).toBe(true)
    expect(
      subjectIsVisibleToCaller(waterloo, { nonclinicalScope: 'none', operatingUnitSlugs: [] }),
    ).toBe(true)
    expect(
      subjectIsVisibleToCaller(waterloo, { nonclinicalScope: 'practice', operatingUnitSlugs: [] }),
    ).toBe(true)
    expect(
      subjectIsReadOnlyForCaller(waterloo, {
        nonclinicalScope: 'practice',
        operatingUnitSlugs: [],
      }),
    ).toBe(true)
    expect(
      subjectIsReadOnlyForCaller(waterloo, {
        nonclinicalScope: 'units',
        operatingUnitSlugs: ['waterloo'],
      }),
    ).toBe(false)
  })
})
