import { describe, expect, it } from 'vitest'
import {
  ENFORCING_DENY_REASONS,
  FEATURES,
  FEATURE_KEYS,
  ORG_TYPE_BY_KEY,
  isNetworkAssignedAllowedKey,
  personAssignmentFor,
  personAssignmentMode,
  productFamilyForFeature,
} from '../index.js'
import {
  createFeatureAssignmentRequestSchema,
  patchFeatureAssignmentRequestSchema,
} from '../schemas/featureAssignments.js'

const NETWORK = ORG_TYPE_BY_KEY.get('network')!.code
const AUDIOLOGY = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const ENT = ORG_TYPE_BY_KEY.get('ent_practice')!.code
const SUPPORT = ORG_TYPE_BY_KEY.get('support_service')!.code
const INVESTOR = ORG_TYPE_BY_KEY.get('investor')!.code
const PLATFORM = ORG_TYPE_BY_KEY.get('platform')!.code

describe('person assignment catalog', () => {
  it('never marks a clinical key or an org-admin.* key as person-assigned', () => {
    for (const def of FEATURES) {
      if (personAssignmentMode(def.key) !== 'none') {
        expect(productFamilyForFeature(def.key), def.key).toBe('business')
        expect(def.key.startsWith('org-admin.'), def.key).toBe(false)
        expect(isNetworkAssignedAllowedKey(def.key)).toBe(true)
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
  })

  it('pins person-row shape for every key and org type', () => {
    const hats = [
      { name: 'platform', type: PLATFORM, group: false },
      { name: 'network', type: NETWORK, group: false },
      { name: 'practice-group', type: NETWORK, group: true },
      { name: 'audiology', type: AUDIOLOGY, group: false },
      { name: 'ent', type: ENT, group: false },
      { name: 'support', type: SUPPORT, group: false },
      { name: 'investor', type: INVESTOR, group: false },
    ]
    for (const key of FEATURE_KEYS) {
      for (const hat of hats) {
        const decision = personAssignmentFor(key, hat.type, hat.group)
        const mode = personAssignmentMode(key)
        const practice =
          key === 'financial.dashboard.practice' && (hat.type === AUDIOLOGY || hat.type === ENT)
        const portfolio =
          key === 'financial.dashboard.portfolio' &&
          hat.type !== AUDIOLOGY &&
          hat.type !== ENT &&
          hat.type !== PLATFORM
        const applies =
          key === 'financial.dashboard.practice'
            ? practice
            : key === 'financial.dashboard.portfolio'
              ? portfolio
              : true
        const rowOnHat =
          mode === 'all-orgs' || (mode === 'regular-network' && hat.type === NETWORK && !hat.group)
        expect(decision.applies, `${key} ${hat.name} applies`).toBe(applies)
        expect(decision.required, `${key} ${hat.name} required`).toBe(applies && rowOnHat)
        expect(decision.scope, `${key} ${hat.name} scope`).toBe(
          rowOnHat && hat.type === NETWORK ? 'practice-list' : 'whole-organization',
        )
      }
    }
    expect(personAssignmentMode('operational.facilities.manage')).toBe('regular-network')
    expect(personAssignmentMode('vcp.calculator')).toBe('all-orgs')
    expect(personAssignmentMode('org-admin.users.manage')).toBe('none')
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
