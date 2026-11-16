import { describe, expect, it } from 'vitest'
import { consentDraftState } from '../consentDocumentService'

const approval = { id: 4, contentHash: 'draft' }

describe('consentDraftState', () => {
  it('names a draft, a ready approval, a published version, and unpublished changes', () => {
    expect(
      consentDraftState({
        draftHash: 'draft',
        latest: null,
        approvals: [],
        usedApprovalIds: new Set(),
      }),
    ).toBe('draft')
    expect(
      consentDraftState({
        draftHash: 'draft',
        latest: null,
        approvals: [approval],
        usedApprovalIds: new Set(),
      }),
    ).toBe('ready_to_publish')
    expect(
      consentDraftState({
        draftHash: 'draft',
        latest: { versionNumber: 2, contentHash: 'draft' },
        approvals: [approval],
        usedApprovalIds: new Set([4]),
      }),
    ).toBe('published')
    expect(
      consentDraftState({
        draftHash: 'next',
        latest: { versionNumber: 2, contentHash: 'draft' },
        approvals: [approval],
        usedApprovalIds: new Set([4]),
      }),
    ).toBe('unpublished_changes')
  })
})
