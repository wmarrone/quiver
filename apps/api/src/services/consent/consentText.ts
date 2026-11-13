import { createHash } from 'node:crypto'
import {
  CONSENT_TYPES,
  canonicalConsentText,
  normalizeConsentPart,
  type ConsentType,
} from '@quiver/types'

const MARKUP = /[<>]|```|^\s*#/m

export class ConsentRuleError extends Error {
  constructor(
    readonly status: number,
    readonly problem: string,
    message: string,
  ) {
    super(message)
    this.name = 'ConsentRuleError'
  }
}

export function assertPlainConsentText(title: string, summary: string, body: string): void {
  if (title.length === 0 || title.length > 200) {
    throw new ConsentRuleError(400, 'bad-request', 'Title must be 1 to 200 characters')
  }
  if (summary.length > 2000) {
    throw new ConsentRuleError(400, 'bad-request', 'Summary must be at most 2000 characters')
  }
  if (body.length === 0 || body.length > 100_000) {
    throw new ConsentRuleError(400, 'bad-request', 'Body must be 1 to 100000 characters')
  }
  if (MARKUP.test(title) || MARKUP.test(summary) || MARKUP.test(body)) {
    throw new ConsentRuleError(400, 'bad-request', 'Consent text must be plain text')
  }
}

export function isConsentType(value: string): value is ConsentType {
  return (CONSENT_TYPES as readonly string[]).includes(value)
}

export function storedConsentText(
  title: string,
  summary: string,
  body: string,
): {
  title: string
  summary: string
  body: string
  contentHash: string
} {
  const stored = {
    title: normalizeConsentPart(title),
    summary: normalizeConsentPart(summary),
    body: normalizeConsentPart(body),
  }
  const canonical = canonicalConsentText(stored.title, stored.summary, stored.body)
  return {
    ...stored,
    contentHash: createHash('sha256').update(canonical, 'utf8').digest('hex'),
  }
}

export function formatConsentCopy(input: {
  title: string
  summary: string
  body: string
  decision: 'agree' | 'decline'
  versionNumber: number
  contentHash: string
  recordedAt: Date
}): string {
  const decision = input.decision === 'agree' ? 'I agree' : 'I decline'
  return [
    input.title,
    '',
    input.summary,
    '',
    input.body,
    '',
    `Decision: ${decision}`,
    `Version: ${input.versionNumber}`,
    `Content hash: ${input.contentHash}`,
    `Recorded: ${input.recordedAt.toISOString()}`,
    '',
  ].join('\n')
}
