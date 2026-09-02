import { describe, expect, it } from 'vitest'
import {
  FEATURE_KEYS,
  accessFamilyForFeature,
  isPlatformStandaloneFeature,
  productFamilyForFeature,
  productFamiliesOrdered,
} from '../featureCatalog.js'
import { isPhiFeatureKey } from '../featureAccessDecisions.js'
import { buildFeatureDefaultRows } from '../featureAccessDefaults.js'
import { ORG_TYPE_BY_KEY } from '../orgTypes.js'

describe('productFamilyForFeature', () => {
  it('maps clinical nav features to clinical family', () => {
    expect(productFamilyForFeature('cdr.clinical-review.read')).toBe('clinical')
    expect(productFamilyForFeature('bullseye.viewer')).toBe('clinical')
  })

  it('maps operational / financial / admin features to business family', () => {
    expect(productFamilyForFeature('vcp.calculator')).toBe('business')
    expect(productFamilyForFeature('financial.dashboard.portfolio')).toBe('business')
    expect(productFamilyForFeature('org-admin.users.manage')).toBe('business')
    expect(productFamilyForFeature('operational.facilities.manage')).toBe('business')
    expect(productFamilyForFeature('acquisition.crm')).toBe('business')
  })

  it('covers every catalog feature', () => {
    for (const key of FEATURE_KEYS) {
      expect(['clinical', 'business']).toContain(productFamilyForFeature(key))
    }
  })

  it('orders families clinical then business', () => {
    expect(productFamiliesOrdered().map((f) => f.key)).toEqual(['clinical', 'business'])
  })
})

describe('accessFamilyForFeature', () => {
  it('maps nav categories to access families', () => {
    expect(accessFamilyForFeature('cdr.clinical-review.read')).toBe('clinical')
    expect(accessFamilyForFeature('financial.dashboard.portfolio')).toBe('financial')
    expect(accessFamilyForFeature('operational.facilities.manage')).toBe('operational')
    expect(accessFamilyForFeature('org-admin.users.manage')).toBe('admin')
    expect(accessFamilyForFeature('org-admin.locations.manage')).toBe('admin')
  })

  it('covers every catalog feature', () => {
    for (const key of FEATURE_KEYS) {
      expect(['clinical', 'financial', 'operational', 'admin']).toContain(
        accessFamilyForFeature(key),
      )
    }
  })
})

describe('buildFeatureDefaultRows family posture', () => {
  const investor = ORG_TYPE_BY_KEY.get('investor')!.code
  const support = ORG_TYPE_BY_KEY.get('support_service')!.code
  const aud = ORG_TYPE_BY_KEY.get('aud_practice')!.code

  const enabled = (orgType: number, role: string, feature: string) =>
    buildFeatureDefaultRows().some(
      (r) => r.orgType === orgType && r.roleKey === role && r.featureKey === feature && r.enabled,
    )

  it('investors get no clinical defaults', () => {
    expect(enabled(investor, 'org_admin', 'cdr.clinical-review.read')).toBe(false)
    expect(enabled(investor, 'org_admin', 'bullseye.viewer')).toBe(false)
    expect(enabled(investor, 'org_admin', 'financial.dashboard.portfolio')).toBe(true)
  })

  it('support_service gets business subset, no clinical', () => {
    expect(enabled(support, 'org_admin', 'cdr.clinical-review.read')).toBe(false)
    expect(enabled(support, 'org_admin', 'operational.facilities.manage')).toBe(true)
    expect(enabled(support, 'org_admin', 'org-admin.users.manage')).toBe(true)
  })

  it('acquisition.crm is not a PHI feature', () => {
    expect(isPhiFeatureKey('acquisition.crm')).toBe(false)
  })

  it('acquisition.crm is not a platformStandalone key', () => {
    expect(isPlatformStandaloneFeature('acquisition.crm')).toBe(false)
  })

  it('acquisition.crm defaults off for every role and org type', () => {
    for (const ot of [0, investor, support, aud, ORG_TYPE_BY_KEY.get('network')!.code]) {
      for (const role of [
        'platform_admin',
        'platform_user',
        'practice_manager',
        'org_admin',
        'org_user',
      ]) {
        expect(enabled(ot, role, 'acquisition.crm')).toBe(false)
      }
    }
  })

  it('practices still get clinical defaults for managers', () => {
    expect(enabled(aud, 'practice_manager', 'cdr.clinical-review.read')).toBe(true)
    expect(enabled(aud, 'practice_manager', 'org-admin.users.manage')).toBe(true)
    expect(enabled(aud, 'practice_manager', 'org-admin.locations.manage')).toBe(true)
  })

  it('network org_admin does not get locations.manage (IWMS uses operational.facilities)', () => {
    const network = ORG_TYPE_BY_KEY.get('network')!.code
    expect(enabled(network, 'org_admin', 'org-admin.locations.manage')).toBe(false)
    expect(enabled(network, 'org_user', 'org-admin.locations.manage')).toBe(false)
    expect(enabled(network, 'org_admin', 'operational.facilities.manage')).toBe(true)
  })

  it('network roles get clinical viewer and CDR, not the simulator', () => {
    const network = ORG_TYPE_BY_KEY.get('network')!.code
    expect(enabled(network, 'org_admin', 'cdr.clinical-review.read')).toBe(true)
    expect(enabled(network, 'org_user', 'bullseye.viewer')).toBe(true)
    expect(enabled(network, 'org_admin', 'bullseye.simulator')).toBe(false)
  })
})
