import { describe, expect, it } from 'vitest'
import { ORG_TYPE_BY_KEY } from '../orgTypes.js'
import {
  ALL_ACCESS_FAMILIES,
  NETWORK_DEFAULT_FAMILIES,
  SUPPORT_SERVICE_DEFAULT_FAMILIES,
  defaultAccessFamiliesForScenario,
} from '../orgWizard.js'

const network = ORG_TYPE_BY_KEY.get('network')!.code
const aud = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const support = ORG_TYPE_BY_KEY.get('support_service')!.code
const investor = ORG_TYPE_BY_KEY.get('investor')!.code

describe('defaultAccessFamiliesForScenario', () => {
  it('locks investor to null (financial-only applied server-side)', () => {
    expect(defaultAccessFamiliesForScenario('investor')).toBeNull()
    expect(defaultAccessFamiliesForScenario('advanced', investor)).toBeNull()
  })

  it('defaults Support Service to operational only', () => {
    expect(defaultAccessFamiliesForScenario('partner_vendor')).toEqual(SUPPORT_SERVICE_DEFAULT_FAMILIES)
    expect(defaultAccessFamiliesForScenario('advanced', support)).toEqual(
      SUPPORT_SERVICE_DEFAULT_FAMILIES,
    )
  })

  it('defaults CE practices and practice groups to all families', () => {
    expect(defaultAccessFamiliesForScenario('owned_clinic', aud)).toEqual(ALL_ACCESS_FAMILIES)
    expect(defaultAccessFamiliesForScenario('practice_group', network, true)).toEqual(
      ALL_ACCESS_FAMILIES,
    )
    expect(defaultAccessFamiliesForScenario('advanced', aud)).toEqual(ALL_ACCESS_FAMILIES)
    expect(defaultAccessFamiliesForScenario('advanced', network, true)).toEqual(ALL_ACCESS_FAMILIES)
  })

  it('defaults ownership Networks to clinical on', () => {
    expect(defaultAccessFamiliesForScenario('network_region', network, false)).toEqual(
      NETWORK_DEFAULT_FAMILIES,
    )
    expect(defaultAccessFamiliesForScenario('advanced', network, false)).toEqual(
      NETWORK_DEFAULT_FAMILIES,
    )
    expect(NETWORK_DEFAULT_FAMILIES.clinical).toBe(true)
  })
})
