import { describe, expect, it } from 'vitest'
import { FEATURE_KEYS, FEATURE_SETS } from '../featureCatalog.js'
import { PHI_FEATURE_KEYS } from '../featureAccessDecisions.js'
import { PLATFORM_ADMIN_EXCLUDED_FEATURE_KEYS } from '../featureAccessGrants.js'
import { canonicalConsentText, isConsentAcknowledgmentType } from '../schemas/consentText.js'

const RETIRED_KEYS = [
  'intake.consent',
  'intake.signature',
  'consent.author',
  'consent.approve',
  'consent.withdraw',
] as const

describe('retired consent and signature feature keys', () => {
  it('omits consent and signature feature keys from catalog, PHI keys, and exclusions', () => {
    const workflows = FEATURE_SETS.find((set) => set.key === 'workflows')
    for (const key of RETIRED_KEYS) {
      expect(FEATURE_KEYS as readonly string[]).not.toContain(key)
      expect(PHI_FEATURE_KEYS as readonly string[]).not.toContain(key)
      expect(PLATFORM_ADMIN_EXCLUDED_FEATURE_KEYS as readonly string[]).not.toContain(key)
      expect(workflows?.features as readonly string[] | undefined).not.toContain(key)
    }
    expect(FEATURE_KEYS).toContain('guest-workflow-access')
    expect(PHI_FEATURE_KEYS).toContain('guest-workflow-access')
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
