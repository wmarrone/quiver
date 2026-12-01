import { describe, expect, it } from 'vitest'
import { consentDraftState } from '../consentDocumentService'

describe('consentDraftState', () => {
  it('names a draft, a published version, and unpublished changes', () => {
    expect(consentDraftState({ draftHash: 'draft', latest: null })).toBe('draft')
    expect(
      consentDraftState({
        draftHash: 'draft',
        latest: { versionNumber: 2, contentHash: 'draft' },
      }),
    ).toBe('published')
    expect(
      consentDraftState({
        draftHash: 'next',
        latest: { versionNumber: 2, contentHash: 'draft' },
      }),
    ).toBe('unpublished_changes')
  })
})
