import { describe, expect, it } from 'vitest'
import {
  ENFORCING_DENY_REASONS,
  FEATURES,
  NETWORK_ASSIGNED_FEATURE_KEYS,
  isNetworkAssignedAllowedKey,
  isNetworkAssignedFeature,
  productFamilyForFeature,
} from '../index.js'
import {
  createFeatureAssignmentRequestSchema,
  patchFeatureAssignmentRequestSchema,
} from '../schemas/featureAssignments.js'

describe('networkAssigned catalog guard (QVR-176 R1 & AC4)', () => {
  it('never marks a clinical key or an org-admin.* key as networkAssigned', () => {
    for (const def of FEATURES) {
      if (def.networkAssigned === true) {
        expect(
          productFamilyForFeature(def.key),
          `${def.key} is clinical and must not carry networkAssigned`,
        ).toBe('business')
        expect(
          def.key.startsWith('org-admin.'),
          `${def.key} is org-admin.* and must not carry networkAssigned`,
        ).toBe(false)
        expect(isNetworkAssignedAllowedKey(def.key)).toBe(true)
        expect(isNetworkAssignedFeature(def.key)).toBe(true)
      }
    }
  })

  it('rejects clinical and org-admin.* keys in isNetworkAssignedAllowedKey', () => {
    expect(isNetworkAssignedAllowedKey('org-admin.users.manage')).toBe(false)
    expect(isNetworkAssignedAllowedKey('org-admin.locations.manage')).toBe(false)
    expect(isNetworkAssignedAllowedKey('cdr.clinical-review.read')).toBe(false)
    expect(isNetworkAssignedAllowedKey('bullseye.viewer')).toBe(false)
    expect(isNetworkAssignedAllowedKey('guest-workflow-access')).toBe(false)
    expect(isNetworkAssignedAllowedKey('operational.facilities.manage')).toBe(true)
    expect(isNetworkAssignedAllowedKey('operational.equipment.manage')).toBe(true)
    expect(isNetworkAssignedAllowedKey('operational.staff.manage')).toBe(true)
    expect(isNetworkAssignedAllowedKey('financial.dashboard.portfolio')).toBe(true)
  })

  it('includes not-assigned and practice-not-assigned in ENFORCING_DENY_REASONS', () => {
    expect(ENFORCING_DENY_REASONS).toContain('not-assigned')
    expect(ENFORCING_DENY_REASONS).toContain('practice-not-assigned')
    expect(NETWORK_ASSIGNED_FEATURE_KEYS).toContain('operational.facilities.manage')
    expect(NETWORK_ASSIGNED_FEATURE_KEYS).toContain('operational.equipment.manage')
    expect(NETWORK_ASSIGNED_FEATURE_KEYS).toContain('operational.staff.manage')
    expect(isNetworkAssignedFeature('operational.facilities.manage')).toBe(true)
    expect(isNetworkAssignedFeature('operational.equipment.manage')).toBe(true)
    expect(isNetworkAssignedFeature('operational.staff.manage')).toBe(true)
    expect(isNetworkAssignedFeature('org-admin.users.manage')).toBe(false)
  })
})

describe('feature assignment request schemas', () => {
  it('accepts "all" or a non-empty unique practice slug list', () => {
    expect(
      createFeatureAssignmentRequestSchema.safeParse({
        featureKey: 'operational.facilities.manage',
        practices: 'all',
        reasonCode: 'role_responsibility',
      }).success,
    ).toBe(true)

    expect(
      createFeatureAssignmentRequestSchema.safeParse({
        featureKey: 'operational.facilities.manage',
        practices: ['pracA', 'pracB'],
        reasonCode: 'project_support',
        note: 'Covers west clinics',
      }).success,
    ).toBe(true)
  })

  it('rejects empty practice list, duplicates, and empty PATCH body', () => {
    expect(
      createFeatureAssignmentRequestSchema.safeParse({
        featureKey: 'operational.facilities.manage',
        practices: [],
        reasonCode: 'role_responsibility',
      }).success,
    ).toBe(false)

    expect(
      createFeatureAssignmentRequestSchema.safeParse({
        featureKey: 'operational.facilities.manage',
        practices: ['pracA', 'pracA'],
        reasonCode: 'role_responsibility',
      }).success,
    ).toBe(false)

    expect(patchFeatureAssignmentRequestSchema.safeParse({}).success).toBe(false)
    expect(patchFeatureAssignmentRequestSchema.safeParse({ practices: ['pracA'] }).success).toBe(
      true,
    )
  })
})
