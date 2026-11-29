import { describe, expect, it } from 'vitest'
import {
  FEATURE_KEYS,
  PHI_FEATURE_KEYS,
  PLATFORM_ADMIN_EXCLUDED_FEATURE_KEYS,
  buildFeatureDefaultRows,
  buildPlatformAdminGrantRows,
  defaultFeatureEnabled,
  isPhiFeatureKey,
} from '../index.js'
import { ORG_TYPES } from '../orgTypes.js'
import { templateRoleKeysForOrgType } from '../featureAccessDefaults.js'

describe('cdr.noah-deleted.read', () => {
  it('is a PHI feature and stays off until an operator grants it', () => {
    expect(FEATURE_KEYS).toContain('cdr.noah-deleted.read')
    expect(isPhiFeatureKey('cdr.noah-deleted.read')).toBe(true)
    expect(PHI_FEATURE_KEYS).toContain('cdr.noah-deleted.read')
    expect(PLATFORM_ADMIN_EXCLUDED_FEATURE_KEYS).toContain('cdr.noah-deleted.read')
    expect(
      buildPlatformAdminGrantRows().some((row) => row.featureKey === 'cdr.noah-deleted.read'),
    ).toBe(false)
    for (const orgType of ORG_TYPES) {
      for (const role of templateRoleKeysForOrgType(orgType.code)) {
        expect(defaultFeatureEnabled(role, 'cdr.noah-deleted.read', orgType.code)).toBe(false)
      }
    }
    expect(
      buildFeatureDefaultRows().some((row) => row.featureKey === 'cdr.noah-deleted.read'),
    ).toBe(false)
  })
})
