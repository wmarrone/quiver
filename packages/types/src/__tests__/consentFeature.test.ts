import { describe, expect, it } from 'vitest'
import { FEATURE_KEYS, FEATURE_SETS } from '../featureCatalog.js'
import { PHI_FEATURE_KEYS } from '../featureAccessDecisions.js'
import { PLATFORM_ADMIN_EXCLUDED_FEATURE_KEYS } from '../featureAccessGrants.js'
import { buildFeatureDefaultRows } from '../featureAccessDefaults.js'
import { canonicalConsentText, isConsentAcknowledgmentType } from '../schemas/consentText.js'

const CONSENT_KEYS = [
  'intake.consent',
  'consent.author',
  'consent.approve',
  'consent.withdraw',
] as const

describe('consent feature keys', () => {
  it('lists the four keys and keeps them off by default', () => {
    for (const key of CONSENT_KEYS) {
      expect(FEATURE_KEYS).toContain(key)
      expect(buildFeatureDefaultRows().some((row) => row.featureKey === key)).toBe(false)
      expect(PLATFORM_ADMIN_EXCLUDED_FEATURE_KEYS).toContain(key)
    }
    const workflows = FEATURE_SETS.find((set) => set.key === 'workflows')
    for (const key of CONSENT_KEYS) {
      expect(workflows?.features).toContain(key)
    }
  })

  it('treats delivery and withdrawal as PHI and authoring as not', () => {
    expect(PHI_FEATURE_KEYS).toContain('intake.consent')
    expect(PHI_FEATURE_KEYS).toContain('intake.signature')
    expect(PLATFORM_ADMIN_EXCLUDED_FEATURE_KEYS).toContain('intake.signature')
    expect(PHI_FEATURE_KEYS).toContain('consent.withdraw')
    expect(PHI_FEATURE_KEYS).not.toContain('consent.author')
    expect(PHI_FEATURE_KEYS).not.toContain('consent.approve')
  })
})

describe('canonicalConsentText', () => {
  it('joins the normalized title, summary, and body with a blank line', () => {
    expect(canonicalConsentText(' Title ', 'Summary', '\uFF21body')).toBe(
      'Title\n\nSummary\n\nAbody',
    )
  })

  it('treats acknowledgment types as checkbox-capable', () => {
    expect(isConsentAcknowledgmentType('npp_receipt')).toBe(true)
    expect(isConsentAcknowledgmentType('marketing')).toBe(true)
    expect(isConsentAcknowledgmentType('photo_video')).toBe(true)
    expect(isConsentAcknowledgmentType('informational')).toBe(true)
    expect(isConsentAcknowledgmentType('treatment')).toBe(false)
    expect(isConsentAcknowledgmentType('financial_agreement')).toBe(false)
    expect(isConsentAcknowledgmentType('roi_hipaa')).toBe(false)
    expect(isConsentAcknowledgmentType('assignment_of_benefits')).toBe(false)
  })
})
