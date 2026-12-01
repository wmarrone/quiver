export function normalizeConsentPart(value: string): string {
  return value.normalize('NFKC').trim()
}

/** NFKC-trimmed title, summary, and body, joined by a blank line. The API hashes these bytes. */
export function canonicalConsentText(title: string, summary: string, body: string): string {
  return [title, summary, body].map(normalizeConsentPart).join('\n\n')
}

export const CONSENT_ACKNOWLEDGMENT_TYPES = [
  'npp_receipt',
  'marketing',
  'photo_video',
  'informational',
] as const

export const CONSENT_SIGNATURE_TYPES = [
  'treatment',
  'financial_agreement',
  'roi_hipaa',
  'assignment_of_benefits',
] as const

export const CONSENT_TYPES = [...CONSENT_ACKNOWLEDGMENT_TYPES, ...CONSENT_SIGNATURE_TYPES] as const

export type ConsentAcknowledgmentType = (typeof CONSENT_ACKNOWLEDGMENT_TYPES)[number]
export type ConsentSignatureType = (typeof CONSENT_SIGNATURE_TYPES)[number]
export type ConsentType = (typeof CONSENT_TYPES)[number]

export function isConsentAcknowledgmentType(value: string): value is ConsentAcknowledgmentType {
  return (CONSENT_ACKNOWLEDGMENT_TYPES as readonly string[]).includes(value)
}

export function isConsentSignatureType(value: string): value is ConsentSignatureType {
  return (CONSENT_SIGNATURE_TYPES as readonly string[]).includes(value)
}
