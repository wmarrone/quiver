import { describe, expect, it } from 'vitest'
import {
  ENFORCING_DENY_REASONS,
  FEATURES,
  NETWORK_ASSIGNED_FEATURE_KEYS,
  isNetworkAssignedAllowedKey,
  isNetworkAssignedFeature,
  orgUsesAssignmentPracticePortfolio,
  personAssignmentScope,
  productFamilyForFeature,
  requiresPersonAssignment,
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
    for (const key of [
      'financial.dashboard.practice',
      'financial.dashboard.portfolio',
      'vcp.calculator',
      'vcp.planner',
    ] as const) {
      expect(isNetworkAssignedFeature(key)).toBe(true)
      expect(personAssignmentScope(key)).toBe('all-orgs')
      expect(requiresPersonAssignment(key, 2, false)).toBe(true)
      expect(requiresPersonAssignment(key, 0, false)).toBe(true)
      expect(requiresPersonAssignment(key, 5, false)).toBe(true)
      expect(requiresPersonAssignment(key, 7, false)).toBe(true)
      expect(requiresPersonAssignment(key, 1, true)).toBe(true)
    }
    expect(personAssignmentScope('operational.facilities.manage')).toBe('regular-network')
    expect(requiresPersonAssignment('operational.facilities.manage', 1, false)).toBe(true)
    expect(requiresPersonAssignment('operational.facilities.manage', 1, true)).toBe(false)
    expect(requiresPersonAssignment('operational.facilities.manage', 2, false)).toBe(false)
    expect(requiresPersonAssignment('operational.equipment.manage', 5, false)).toBe(false)
    expect(orgUsesAssignmentPracticePortfolio(1)).toBe(true)
    expect(orgUsesAssignmentPracticePortfolio(2)).toBe(false)
    expect(orgUsesAssignmentPracticePortfolio(0)).toBe(false)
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
