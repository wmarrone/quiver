import { describe, expect, it } from 'vitest'
import {
  FEATURE_KEYS,
  MARKETING_SUPPORT_LIST_COLUMN_KEYS,
  MARKETING_SUPPORT_LIST_DENIED_COLUMN_KEYS,
  PLATFORM_ADMIN_EXCLUDED_FEATURE_KEYS,
  PHI_FEATURE_KEYS,
  buildFeatureDefaultRows,
  buildPlatformAdminGrantRows,
  defaultFeatureEnabled,
  isPhiFeatureKey,
  marketingSupportListCriteriaSchema,
  productFamilyForFeature,
  roleKeysForOrgType,
} from '../index.js'
import { ORG_TYPES } from '../orgTypes.js'

describe('marketing.support_lists catalog (slice 0)', () => {
  it('is a PHI feature and a business-family operational key', () => {
    expect(FEATURE_KEYS).toContain('marketing.support_lists')
    expect(isPhiFeatureKey('marketing.support_lists')).toBe(true)
    expect(PHI_FEATURE_KEYS).toContain('marketing.support_lists')
    expect(productFamilyForFeature('marketing.support_lists')).toBe('business')
  })

  it('does not auto-grant platform_admin (C4)', () => {
    expect(PLATFORM_ADMIN_EXCLUDED_FEATURE_KEYS).toContain('marketing.support_lists')
    const rows = buildPlatformAdminGrantRows()
    expect(rows.some((r) => r.featureKey === 'marketing.support_lists')).toBe(false)
    expect(rows.every((r) => r.enabled)).toBe(true)
  })

  it('is default-off for every org type and role', () => {
    for (const ot of ORG_TYPES) {
      for (const role of roleKeysForOrgType(ot.code)) {
        expect(defaultFeatureEnabled(role, 'marketing.support_lists', ot.code)).toBe(false)
      }
    }
    expect(buildFeatureDefaultRows().some((r) => r.featureKey === 'marketing.support_lists')).toBe(
      false,
    )
  })
})

describe('marketing support list criteria Zod (B3)', () => {
  it('rejects unknown predicate type', () => {
    const parsed = marketingSupportListCriteriaSchema.safeParse({
      version: 1,
      all: [{ type: 'sql', sql: 'select 1' }],
    })
    expect(parsed.success).toBe(false)
  })

  it('rejects unknown event', () => {
    const parsed = marketingSupportListCriteriaSchema.safeParse({
      version: 1,
      all: [{ type: 'event_delay', event: 'yesterday', delayDays: 5 }],
    })
    expect(parsed.success).toBe(false)
  })

  it('rejects extra keys on the document and on a predicate', () => {
    expect(
      marketingSupportListCriteriaSchema.safeParse({
        version: 1,
        all: [],
        extra: true,
      }).success,
    ).toBe(false)
    expect(
      marketingSupportListCriteriaSchema.safeParse({
        version: 1,
        all: [{ type: 'not_returned', sneak: 1 }],
      }).success,
    ).toBe(false)
  })

  it('accepts List A and List B documents', () => {
    const listA = marketingSupportListCriteriaSchema.safeParse({
      version: 1,
      all: [
        { type: 'event_delay', event: 'fitting_completed', delayDays: 45 },
        { type: 'not_returned' },
        { type: 'no_future_appointment_within', months: 3 },
      ],
    })
    expect(
      marketingSupportListCriteriaSchema.safeParse({
        version: 1,
        all: [{ type: 'not_returned' }],
        fitSignalAny: [{ type: 'has_hearing_aid_fit' }],
      }).success,
    ).toBe(false)
    const listB = marketingSupportListCriteriaSchema.safeParse({
      version: 1,
      all: [
        { type: 'appointment_status', status: 'completed' },
        { type: 'event_delay', event: 'appointment_completed', delayDays: 5 },
        { type: 'appointment_types', mode: 'all', quiverKeys: [] },
        { type: 'age_min', years: 18 },
      ],
    })
    expect(listA.success).toBe(true)
    expect(listB.success).toBe(true)
  })
})

describe('marketing support list column allowlist (C2 / C7)', () => {
  it('denies ehr_id, serials, notes, secondary_phone, and street', () => {
    for (const denied of MARKETING_SUPPORT_LIST_DENIED_COLUMN_KEYS) {
      expect(MARKETING_SUPPORT_LIST_COLUMN_KEYS).not.toContain(denied)
    }
    expect(MARKETING_SUPPORT_LIST_COLUMN_KEYS.some((k) => k.includes('ehr_id'))).toBe(false)
    expect(MARKETING_SUPPORT_LIST_COLUMN_KEYS.some((k) => k.includes('serial'))).toBe(false)
    expect(MARKETING_SUPPORT_LIST_COLUMN_KEYS.some((k) => k.includes('notes'))).toBe(false)
    expect(MARKETING_SUPPORT_LIST_COLUMN_KEYS.some((k) => k.includes('secondary_phone'))).toBe(
      false,
    )
    expect(MARKETING_SUPPORT_LIST_COLUMN_KEYS.some((k) => k.includes('address_line'))).toBe(false)
  })
})
