import { describe, expect, it } from 'vitest'
import { ORG_TYPE_BY_KEY } from '../orgTypes.js'
import { isPracticeOrgTypeCode, orgUsesNonclinicalGrants, roleKeysForUser } from '../userRoles.js'

const platform = ORG_TYPE_BY_KEY.get('platform')!.code
const aud = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const network = ORG_TYPE_BY_KEY.get('network')!.code

describe('userRoles', () => {
  it('isPracticeOrgTypeCode', () => {
    expect(isPracticeOrgTypeCode(aud)).toBe(true)
    expect(isPracticeOrgTypeCode(network)).toBe(false)
  })

  it('orgUsesNonclinicalGrants', () => {
    expect(orgUsesNonclinicalGrants(aud, false)).toBe(true)
    expect(orgUsesNonclinicalGrants(network, false)).toBe(false)
    expect(orgUsesNonclinicalGrants(network, true)).toBe(true)
  })

  it('roleKeysForUser platform', () => {
    expect(roleKeysForUser(platform, true, false)).toEqual(['platform_admin'])
    expect(roleKeysForUser(platform, false, false)).toEqual(['platform_user'])
  })

  it('roleKeysForUser practice', () => {
    expect(roleKeysForUser(aud, true, false)).toEqual(['practice_manager'])
    expect(roleKeysForUser(aud, false, true)).toEqual(['practice_provider'])
    expect(roleKeysForUser(aud, false, false)).toEqual(['practice_pcc'])
    expect(roleKeysForUser(aud, true, true)).toEqual(['practice_manager', 'practice_provider'])
  })

  it('roleKeysForUser other org', () => {
    expect(roleKeysForUser(network, true, false)).toEqual(['org_admin'])
    expect(roleKeysForUser(network, false, false)).toEqual(['org_user'])
  })
})
